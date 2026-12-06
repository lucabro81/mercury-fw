/**
 * What the commands do. The real pieces (the suite from this app's suites
 * folder, conversations with a composed Mercury, a throwaway vault per task)
 * are the default dependencies; a test hands in its own.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { compareRuns, formatComparison } from "./compare.ts";
import { collectConditions, type RunConditions } from "./conditions.ts";
import type { Suite } from "./contract.ts";
import { buildPlugins, runBatch, selectTasks, type Candidates, type HarnessDeps, type TaskResult } from "./harness.ts";
import { loadSuite, REPO_ROOT, suitePath } from "./load.ts";
import { openMercuryConversation } from "./mercury-conversation.ts";
import type { CompareOptions, RunOptions } from "./program.ts";
import { exitCodeFor, formatReport } from "./report.ts";
import { soleSkill } from "./skill-override.ts";
import { writeSkillOptRollout } from "./skillopt-out.ts";

export type CommandDeps = {
  loadSuite: (name: string) => Promise<Suite>;
  harness: HarnessDeps;
  /** The conditions of a run of `skillBody` on the suite `name`. */
  conditions: (skillBody: string, name: string) => Promise<RunConditions>;
  print: (line: string) => void;
};

/** A task's result in one of the run's repeats (1 to n). */
export type RunResult = TaskResult & { repeat: number };

/** What `--json` writes: the run's conditions (null until they're taken) and its results so far. */
export type RunFile = { conditions: RunConditions | null; results: RunResult[] };

/** git's stdout for `args`, run in the repo; throws when git fails. */
async function git(args: string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err.trim()}`);
  return out;
}

/** Writes `files` (vault-relative path to content) into the vault at `vault`, folders made as needed. */
export async function seedVaultFiles(vault: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(vault, path)), { recursive: true });
    await writeFile(join(vault, path), content);
  }
}

/** The real dependencies. */
const realDeps: CommandDeps = {
  loadSuite: (name) => loadSuite(name),
  harness: {
    open: openMercuryConversation,
    makeVault: () => mkdtemp(join(tmpdir(), "model-bench-vault-")),
    seedVault: (vault, files) => seedVaultFiles(vault, files),
    removeVault: (path) => rm(path, { recursive: true, force: true }),
    now: () => Date.now(),
  },
  conditions: (skillBody, name) => collectConditions(skillBody, dirname(suitePath(name)), { git, env: process.env }),
  print: console.log,
};

/** Writes `file` to `path` as JSON. */
const writeRun = (path: string, file: RunFile) => writeFile(path, `${JSON.stringify(file, null, 2)}\n`);

/** The suite's one skill with `candidate` in it when given: the candidates a run passes, and the body that runs. */
function skillOf(suite: Suite, candidate: string | undefined): { candidates: Candidates; body: string } {
  const noCli = async () => ({ ok: false as const, exitCode: 1, error: "no CLI" });
  const name = soleSkill(buildPlugins(suite, noCli, {}));
  const candidates: Candidates = candidate === undefined ? {} : { [name]: candidate };
  const body = buildPlugins(suite, noCli, candidates).flatMap((p) => p.skills ?? []).find((s) => s.name === name)!.body;
  return { candidates, body };
}

/**
 * `model-bench run`: the tasks, `--repeat` times (once by default), and the
 * report printed; exits 1 when a task couldn't run. The run's conditions are
 * taken before any task. The JSON file, when asked for, is emptied first (a
 * path that can't be written stops the run before any task, and no earlier
 * run's results stay in it) and rewritten as each task ends, so a run cut
 * short keeps what it did.
 */
export async function runCommand(opts: RunOptions, deps: CommandDeps = realDeps): Promise<number> {
  const json = opts.json;
  if (json !== undefined) {
    await mkdir(dirname(json), { recursive: true });
    await writeRun(json, { conditions: null, results: [] });
  }
  const suite = await deps.loadSuite(opts.suite);
  const tasks = selectTasks(suite.tasks, {
    ...(opts.split === undefined ? {} : { split: opts.split }),
    ...(opts.ids === undefined ? {} : { ids: opts.ids }),
  });
  const candidate = opts.skill === undefined ? undefined : await Bun.file(opts.skill).text();
  const skill = skillOf(suite, candidate);
  const conditions = await deps.conditions(skill.body, opts.suite);
  const done: RunResult[] = [];
  for (let repeat = 1; repeat <= (opts.repeat ?? 1); repeat++) {
    const progress = json === undefined ? undefined : (soFar: TaskResult[]) => writeRun(json, { conditions, results: [...done, ...soFar.map((r) => ({ ...r, repeat }))] });
    const results = await runBatch(suite, tasks, skill.candidates, deps.harness, progress);
    done.push(...results.map((r) => ({ ...r, repeat })));
  }
  if (json !== undefined) await writeRun(json, { conditions, results: done });
  if (opts.skilloptOut !== undefined) await writeSkillOptRollout(opts.skilloptOut, done);
  for (const line of formatReport(done)) deps.print(line);
  return exitCodeFor(done);
}

/** The run file at `path`; throws, naming it, when it isn't one. */
async function readRun(path: string): Promise<RunFile> {
  const data = (await Bun.file(path).json()) as unknown;
  const ok = typeof data === "object" && data !== null && "conditions" in data && Array.isArray((data as RunFile).results);
  if (!ok) throw new Error(`${path} isn't the results of a model-bench run (run --json)`);
  return data as RunFile;
}

/** `model-bench compare`: the comparison of the two runs printed; exits 0 whatever the verdict. */
export async function compareCommand(opts: CompareOptions, deps: Pick<CommandDeps, "print"> = realDeps): Promise<number> {
  const [baseline, candidate] = await Promise.all([readRun(opts.baseline), readRun(opts.candidate)]);
  for (const line of formatComparison(compareRuns(baseline, candidate))) deps.print(line);
  return 0;
}
