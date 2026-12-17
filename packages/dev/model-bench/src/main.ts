/**
 * What the commands do. The real pieces (the suites of the app and of its
 * packages, the models from its bench/models.ts, conversations with a composed Mercury,
 * a throwaway folder per task) are the default dependencies; a test hands in
 * its own.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { makeOutDir, modelsPath, resultsDir } from "./app.ts";
import { compareRuns, formatComparison } from "./compare.ts";
import { collectConditions, conditionsDiffer, type RunConditions, type SkillsRan } from "./conditions.ts";
import type { Suite, Task } from "./contract.ts";
import { composeSuite, pluginsOf, runBatch, selectTasks, type HarnessDeps, type SkillStates, type TaskResult } from "./harness.ts";
import { loadSuite, suiteDir } from "./load.ts";
import { comboName, formatDuration, formatSummary, missingPairs, setupSlug, stamp, type SummaryRow } from "./matrix.ts";
import { openMercuryConversation } from "./mercury-conversation.ts";
import { loadModels, pickModels, showModel, type ModelEntry, type ModelShown, type RunModel } from "./models.ts";
import type { CompareOptions, RunOptions } from "./program.ts";
import { exitCodeFor, formatReport } from "./report.ts";
import { formatScorecard } from "./scorecard.ts";
import { parseSetups, resolveSetup, setupLabel } from "./setup.ts";
import { skillNames } from "./skill-override.ts";
import { writeSkillOptRollout } from "./skillopt-out.ts";

export type CommandDeps = {
  loadSuite: (name: string) => Promise<Suite>;
  /** The models of models.ts, by key. */
  loadModels: () => Promise<Record<string, ModelEntry>>;
  /** What a model's provider says of it; throws when it can't reach the model. */
  showModel: (entry: ModelEntry) => Promise<ModelShown>;
  harness: HarnessDeps;
  /** The conditions of a run with `skills` on the suite `name`, on `model`. */
  conditions: (skills: SkillsRan, name: string, model: RunModel) => Promise<RunConditions>;
  /** Where a run's folder goes when `--out` isn't given. */
  resultsDir: string;
  now: () => Date;
  print: (line: string) => void;
};

/** A task's result in one of the run's repeats (1 to n). */
export type RunResult = TaskResult & { repeat: number };

/** What a combination's file holds: the run's conditions (null until they're taken) and its results so far. */
export type RunFile = { conditions: RunConditions | null; results: RunResult[] };

/** git's stdout for `args`, run in the folder `cwd` with `home` as the home folder, where the person's git settings are; throws when git fails. */
async function git(args: string[], cwd: string, home: string | undefined): Promise<string> {
  const proc = Bun.spawn(["git", ...args], { cwd, env: { ...process.env, ...(home === undefined ? {} : { HOME: home }) }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err.trim()}`);
  return out;
}

/** Writes `files` (path in the folder to content) into a task's folder `dir`, folders made as needed. */
export async function writeTaskFiles(dir: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
}

/** The real dependencies, on the app in `app`; `home` is the user's real home folder. */
export const realDeps = (app: string, home: string | undefined): CommandDeps => ({
  loadSuite: (name) => loadSuite(name, app),
  loadModels: () => loadModels(modelsPath(app)),
  showModel: (entry) => showModel(entry),
  harness: {
    open: openMercuryConversation,
    makeDir: () => mkdtemp(join(tmpdir(), "model-bench-task-")),
    writeFiles: writeTaskFiles,
    removeDir: (path) => rm(path, { recursive: true, force: true }),
    now: () => Date.now(),
  },
  conditions: (skills, name, model) => collectConditions(skills, suiteDir(name, app), { git: (args) => git(args, app, home), model, suite: name }),
  resultsDir: resultsDir(app),
  now: () => new Date(),
  print: console.log,
});

/** Writes `file` to `path` as JSON. */
const writeRun = (path: string, file: RunFile) => writeFile(path, `${JSON.stringify(file, null, 2)}\n`);

/** A file's text, undefined when there's no such file. */
const readIfThere = async (path: string) => ((await Bun.file(path).exists()) ? Bun.file(path).text() : undefined);

/** The skills' states a run of one suite asks for, one per setup, each
 * `--setup` resolved against the suite's skills. Throws before any task on
 * what can't run. */
async function statesFor(suite: Suite, opts: RunOptions): Promise<SkillStates[]> {
  const plugins = pluginsOf(composeSuite(suite, {}));
  const states: SkillStates[] = [];
  for (const setup of parseSetups(opts.setups ?? [])) states.push(await resolveSetup(setup, skillNames(plugins), readIfThere));
  return states;
}

/** Each skill of the suite as it runs in `states`: out, or the body it has. */
function skillsRan(suite: Suite, states: SkillStates): SkillsRan {
  const skills = pluginsOf(composeSuite(suite, states)).flatMap((p) => p.skills ?? []);
  const ran: SkillsRan = {};
  for (const name of skillNames(pluginsOf(composeSuite(suite, {})))) {
    const skill = skills.find((s) => s.name === name);
    ran[name] = skill === undefined ? "off" : { body: skill.body };
  }
  return ran;
}

/** The run file in `data`, read from `path`; throws, naming it, when it isn't one. */
function asRunFile(data: unknown, path: string): RunFile {
  const ok = typeof data === "object" && data !== null && "conditions" in data && Array.isArray((data as RunFile).results);
  // A file cut short before its conditions is started over, whatever it holds.
  const current = ok && ((data as RunFile).conditions === null || (data as RunFile).results.every((r) => Array.isArray(r.misses)));
  if (!current) throw new Error(`${path} isn't the results of a bench run, or an older bench wrote it`);
  return data as RunFile;
}

/** The results a combination's file at `path` already has, to resume a run
 * of the tasks `ids` over `repeats` repeats from: none when there's no file or
 * it was cut short before its conditions were taken, and none of the tasks
 * that couldn't run, which run again. Throws, naming it, when it isn't a
 * run's, was made on a tree with changes or under other conditions than
 * `conditions`, or holds results this run doesn't ask for. */
async function keptResults(path: string, conditions: RunConditions, ids: string[], repeats: number): Promise<RunResult[]> {
  if (!(await Bun.file(path).exists())) return [];
  const file = asRunFile(await Bun.file(path).json(), path);
  if (file.conditions === null) return [];
  if (file.conditions.commit === "" || conditions.commit === "") throw new Error(`${path} can't be resumed without a commit to say which code ran: commit the app, then run on another --out`);
  if (!file.conditions.clean || !conditions.clean) throw new Error(`${path} was made on a tree with uncommitted changes, so it can't be resumed: commit, then run on another --out`);
  const differ: string[] = conditionsDiffer(file.conditions, conditions);
  if (JSON.stringify(file.conditions.skills) !== JSON.stringify(conditions.skills)) differ.push("skills");
  if (differ.length > 0) throw new Error(`${path} was made under other conditions (${differ.join(", ")}): use another --out, or remove it`);
  const extra = file.results.filter((r) => !ids.includes(r.id) || r.repeat > repeats);
  if (extra.length > 0) {
    const named = extra.map((r) => `${r.id} #${r.repeat}`).join(", ");
    throw new Error(`${path} has results this run doesn't ask for (${named}): use another --out, or the same --task, --split and --repeat`);
  }
  return file.results.filter((r) => r.error === undefined);
}

/** One combination of the run: a suite, a model, a setup, and where it stands. */
type Combination = {
  suite: string;
  definition: Suite;
  tasks: Task[];
  model: ModelEntry;
  states: SkillStates;
  conditions: RunConditions;
  setup: string;
  /** Its file in `--out` (without extension), when the run writes one. */
  file?: string;
  kept: RunResult[];
  todo: Array<{ repeat: number; ids: string[] }>;
};

/** What a task is taken to last before the run has timed one. */
const ESTIMATED_SECONDS = 40;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * `mfw bench run`: every combination (suites × models, or models × setups
 * on one suite), one after the other, each task `--repeat` times. Everything
 * that can fail on the input (suites, models, setups, the models' servers, the
 * `--out` folder, the files a rerun resumes) fails before any task. Each
 * combination's results go to its file in `--out`, rewritten as each task
 * ends, and a rerun on the same folder runs only what's missing; its detail
 * goes next to it as `.txt`, its scorecard to stdout, then a summary table
 * when there was more than one. Exits 1 when a task couldn't run.
 */
export async function runCommand(opts: RunOptions, deps: CommandDeps): Promise<number> {
  if (opts.suites.length > 1 && (opts.setups !== undefined || opts.split !== undefined || opts.ids !== undefined)) {
    throw new Error("--setup, --split and --task go with one suite: with several, each runs every task with all its skills on");
  }
  const twice = opts.suites.find((s, i) => opts.suites.indexOf(s) !== i);
  if (twice !== undefined) throw new Error(`the suite "${twice}" is named twice`);
  const models = pickModels(await deps.loadModels(), opts.models);
  const shown = new Map<string, ModelShown>();
  for (const model of models) shown.set(model.key, await deps.showModel(model));
  const repeats = opts.repeat ?? 1;

  const planned: Array<Omit<Combination, "conditions" | "setup" | "kept" | "todo">> = [];
  for (const name of opts.suites) {
    const definition = await deps.loadSuite(name);
    const tasks = selectTasks(definition.tasks, {
      ...(opts.split === undefined ? {} : { split: opts.split }),
      ...(opts.ids === undefined ? {} : { ids: opts.ids }),
    });
    if (tasks.length === 0) throw new Error(`the ${name} suite has no task to run${opts.split === undefined ? "" : ` in the ${opts.split} split`}`);
    const setups = await statesFor(definition, opts);
    for (const model of models) for (const states of setups) planned.push({ suite: name, definition, tasks, model, states });
  }
  if (opts.skilloptOut !== undefined && planned.length > 1) throw new Error("--skillopt-out takes one combination: one suite, one model, one setup");

  const out = opts.skilloptOut !== undefined && opts.out === undefined ? undefined : (opts.out ?? join(deps.resultsDir, `${opts.suites.join("+")}-${stamp(deps.now())}`));
  if (out !== undefined) await makeOutDir(out, deps.resultsDir);

  const combinations: Combination[] = [];
  const names = new Set<string>();
  for (const p of planned) {
    const conditions = await deps.conditions(skillsRan(p.definition, p.states), p.suite, { ...p.model, ...shown.get(p.model.key)! });
    const name = comboName(p.suite, p.model.key, setupSlug(p.states, conditions.skills));
    if (names.has(name)) throw new Error(`two combinations would write to the same file, ${name}: give the models keys that differ in letters or digits`);
    names.add(name);
    const file = out === undefined ? undefined : join(out, name);
    const kept = file === undefined ? [] : await keptResults(`${file}.json`, conditions, p.tasks.map((t) => t.id), repeats);
    const todo = missingPairs(p.tasks.map((t) => t.id), repeats, kept);
    combinations.push({ ...p, conditions, setup: setupLabel(p.states, conditions.skills), ...(file === undefined ? {} : { file }), kept, todo });
  }

  const total = combinations.reduce((sum, c) => sum + c.todo.reduce((n, t) => n + t.ids.length, 0), 0);
  deps.print(
    total === 0
      ? `${plural(combinations.length, "combination")}, nothing left to run`
      : `${plural(combinations.length, "combination")}, ${plural(total, "task run")}: about ${formatDuration(total * ESTIMATED_SECONDS)} at ${ESTIMATED_SECONDS}s a task`,
  );

  let ran = 0;
  let spent = 0;
  const everything: RunResult[] = [];
  const summary: SummaryRow[] = [];
  for (const c of combinations) {
    const results = [...c.kept];
    const save = async () => {
      if (c.file !== undefined) await writeRun(`${c.file}.json`, { conditions: c.conditions, results });
    };
    await save();
    for (const { repeat, ids } of c.todo) {
      const tasks = ids.map((id) => c.tasks.find((t) => t.id === id)!);
      const before = results.length;
      const progress = async (soFar: TaskResult[]) => {
        results.splice(before, results.length - before, ...soFar.map((r) => ({ ...r, repeat })));
        await save();
        const last = soFar.at(-1)!;
        ran++;
        spent += last.seconds;
        const left = total - ran;
        const rest = formatDuration((left * spent) / ran);
        const eta = left === 0 ? "done" : rest === "under a minute" ? "under a minute left" : `about ${rest} left`;
        deps.print(`[${ran}/${total}] ${c.suite} · ${c.model.key} · ${c.setup} · ${last.id} #${repeat} ${last.hard === 1 ? "passed" : "FAILED"} · ${eta}`);
      };
      await runBatch(c.definition, tasks, c.states, c.model, deps.harness, progress);
    }
    const card = formatScorecard({ suite: c.suite, setup: c.setup, conditions: c.conditions, results });
    if (c.file !== undefined) await writeFile(`${c.file}.txt`, `${[...formatReport(results), "", ...card].join("\n")}\n`);
    for (const line of ["", ...card]) deps.print(line);
    everything.push(...results);
    summary.push({ suite: c.suite, model: c.model.key, setup: c.setup, results });
  }
  if (combinations.length > 1) for (const line of ["", ...formatSummary(summary)]) deps.print(line);
  if (opts.skilloptOut !== undefined) await writeSkillOptRollout(opts.skilloptOut, everything);
  return exitCodeFor(everything);
}

/** The run file at `path`; throws, naming it, when it isn't one. */
async function readRun(path: string): Promise<RunFile> {
  return asRunFile(await Bun.file(path).json(), path);
}

/** `mfw bench compare`: the comparison of the two runs printed; exits 0 whatever the verdict. */
export async function compareCommand(opts: CompareOptions, deps: Pick<CommandDeps, "print">): Promise<number> {
  const [a, b] = await Promise.all([readRun(opts.a), readRun(opts.b)]);
  for (const line of formatComparison(compareRuns(a, b))) deps.print(line);
  return 0;
}
