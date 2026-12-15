/**
 * Runs a suite's tasks and scores them: each task in a fresh conversation on
 * its own vault, the suite's plugins built on a fake CLI answering from the
 * task's fixtures and then the suite's, with the candidate skills in them.
 * A task's turns are read and checked the way an e2e case's are
 * (`turnFromDump`, `createExpect`): `hard` is 1 when every check passed,
 * `soft` the fraction that did. What opens a conversation is injected; the
 * real one composes Mercury (`mercury-conversation.ts`).
 */
import { createExpect, turnFromDump, type Check, type Turn } from "@mercury-fw/cli/e2e";
import type { Plugin } from "@mercury-fw/plugin-types";
import type { Fixture, Fixtures, RunCli, Split, Suite, SuiteRun, Task } from "./contract.ts";
import { createFakeCli } from "./fixtures.ts";
import type { ModelEntry } from "./models.ts";
import { skillNames, withSkillIn, type SkillState } from "./skill-override.ts";

/** A conversation with Mercury: each turn's `/dump` steps and its final reply. */
export type Conversation = {
  send: (text: string) => Promise<{ steps: unknown[]; text: string }>;
  close: () => Promise<void>;
};

export type HarnessDeps = {
  /** Opens a conversation with Mercury running only `plugins` on `model`, on the vault at `vaultPath`. */
  open: (plugins: Plugin[], vaultPath: string, model: ModelEntry) => Promise<Conversation>;
  makeVault: () => Promise<string>;
  /** Writes `files` (vault-relative path to content) into the vault at `vaultPath`. */
  seedVault: (vaultPath: string, files: Record<string, string>) => Promise<void>;
  removeVault: (path: string) => Promise<void>;
  /** Milliseconds. */
  now: () => number;
};

/** One turn as the result keeps it: what was sent, then the turn. */
export type SentTurn = { sent: string } & Turn;

export type TaskResult = {
  id: string;
  split: Split;
  taskType: string;
  hard: 0 | 1;
  soft: number;
  checks: Check[];
  turns: SentTurn[];
  /** The commands no fixture answered, each as its argv. */
  unmatched: string[][];
  seconds: number;
  /** Why the task stopped before its checks, when it did. */
  error?: string;
};

/** What a task id may be: safe as a file name, and as SkillOpt's `predictions/<id>/` folder (at most 128 characters, no `..`). */
const SAFE_ID = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** The tasks to run: those of `split` when given, those named in `ids` in
 * their order when given, every task otherwise. Throws on a task id that's
 * repeated or unsafe as a file name, on a task that can't run (no turns, a
 * first turn needing one before it, a vault note outside the vault), and on an
 * id that isn't there or is named twice. */
export function selectTasks(tasks: Task[], { split, ids }: { split?: Split; ids?: string[] }): Task[] {
  const byId = new Map<string, Task>();
  for (const t of tasks) {
    if (!SAFE_ID.test(t.id)) throw new Error(`the task id "${t.id}" isn't safe as a file name`);
    if (byId.has(t.id)) throw new Error(`two tasks have the id "${t.id}"`);
    if (t.turns.length === 0) throw new Error(`the task "${t.id}" has no turns`);
    if (typeof t.turns[0] !== "string") throw new Error(`the task "${t.id}" starts with a function turn, which needs a turn before it`);
    const outside = Object.keys(t.vault ?? {}).find((p) => p.startsWith("/") || p.split("/").includes(".."));
    if (outside !== undefined) throw new Error(`the task "${t.id}" has a vault note outside the vault: ${outside}`);
    byId.set(t.id, t);
  }
  const inSplit = split === undefined ? tasks : tasks.filter((t) => t.split === split);
  if (ids === undefined) return inSplit;
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated !== undefined) throw new Error(`the task "${repeated}" is named twice`);
  return ids.map((id) => {
    const found = inSplit.find((t) => t.id === id);
    if (!found) throw new Error(split === undefined ? `no task "${id}"` : `no task "${id}" in the ${split} split`);
    return found;
  });
}

/** The fixtures `given` stands for, made anew when it's a function. */
const fixturesOf = (given: Fixtures | undefined): Fixture[] => (typeof given === "function" ? given() : (given ?? []));

/** An error's message. */
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The score of `checks`: a run checking nothing proves nothing. */
function score(checks: Check[]): { hard: 0 | 1; soft: number } {
  if (checks.length === 0) return { hard: 0, soft: 0 };
  const passed = checks.filter((c) => c.ok).length;
  return { hard: passed === checks.length ? 1 : 0, soft: passed / checks.length };
}

/** The skills' states in a run, by skill name: the skills not named keep their own. */
export type SkillStates = Record<string, SkillState>;

/** The plugins `suite` builds on `runCliFn`, their skills in `states`.
 * Throws when it builds none, two with one name, or `states` names a skill
 * no plugin has. */
export function buildPlugins(suite: Suite, runCliFn: RunCli, states: SkillStates): Plugin[] {
  let plugins = suite.plugins(runCliFn);
  if (plugins.length === 0) throw new Error("the suite builds no plugin");
  const twice = plugins.find((p, i) => plugins.findIndex((q) => q.name === p.name) !== i);
  if (twice !== undefined) throw new Error(`the suite builds two plugins named "${twice.name}"`);
  for (const [skill, state] of Object.entries(states)) plugins = withSkillIn(plugins, skill, state);
  return plugins;
}

/** Runs `task` with the plugins `suite` builds, their skills in `states`. */
async function runTask(suite: Suite, task: Task, states: SkillStates, model: ModelEntry, deps: HarnessDeps): Promise<TaskResult> {
  const started = deps.now();
  // The fixture factories are the task's own code: one that throws fails its task, below, not the batch.
  let fixtures: Fixture[] = [];
  let fixturesError: unknown;
  try {
    fixtures = [...fixturesOf(task.fixtures), ...fixturesOf(suite.fixtures)];
  } catch (err) {
    fixturesError = err;
  }
  const cli = createFakeCli(fixtures);
  const plugins = buildPlugins(suite, cli.run, states);
  const turns: SentTurn[] = [];
  let checks: Check[];
  let error: string | undefined;
  const vault = await deps.makeVault();
  try {
    if (fixturesError !== undefined) throw fixturesError;
    if (task.vault !== undefined) await deps.seedVault(vault, task.vault);
    const conversation = await deps.open(plugins, vault, model);
    try {
      for (const text of task.turns) {
        const sent = typeof text === "string" ? text : text(turns.at(-1)!);
        const turnStarted = deps.now();
        const reply = await conversation.send(sent);
        const data = turnFromDump(reply.steps);
        const answer = data.calls.length === 0 && data.answer === "" ? reply.text : data.answer;
        turns.push({ sent, calls: data.calls, answer, seconds: (deps.now() - turnStarted) / 1000 });
      }
    } finally {
      await conversation.close();
    }
    const skills: SuiteRun["skills"] = {};
    for (const name of skillNames(suite.plugins(cli.run))) {
      const state = states[name] ?? "on";
      skills[name] = typeof state === "string" ? state : "candidate";
    }
    const run: SuiteRun = { turns, last: turns.at(-1)!, skills };
    const recorder = createExpect(run);
    try {
      task.check(run, recorder.expect);
      checks = recorder.checks();
      if (checks.length === 0) checks = [{ label: "the task made no checks", ok: false }];
    } catch (err) {
      checks = [...recorder.checks(), { label: `check threw: ${messageOf(err)}`, ok: false }];
    }
  } catch (err) {
    error = messageOf(err);
    checks = [{ label: `run failed: ${error}`, ok: false }];
  } finally {
    await deps.removeVault(vault);
  }
  const { hard, soft } = error === undefined ? score(checks) : { hard: 0 as const, soft: 0 };
  return {
    id: task.id,
    split: task.split,
    taskType: task.taskType,
    hard,
    soft,
    checks,
    turns,
    unmatched: cli.unmatched(),
    seconds: (deps.now() - started) / 1000,
    ...(error === undefined ? {} : { error }),
  };
}

/** Runs `tasks` one after the other on `model`, with the suite's plugins' skills in
 * `states`, handing the results so far to `onResult` after each. A task that
 * fails is scored 0, never stops the batch; plugins that can't be built as
 * asked (none, two with one name, a state for a skill none has) stop it
 * before any turn. */
export async function runBatch(
  suite: Suite,
  tasks: Task[],
  states: SkillStates,
  model: ModelEntry,
  deps: HarnessDeps,
  onResult: (soFar: TaskResult[]) => Promise<void> = async () => {},
): Promise<TaskResult[]> {
  buildPlugins(suite, createFakeCli([]).run, states);
  const results: TaskResult[] = [];
  for (const task of tasks) {
    results.push(await runTask(suite, task, states, model, deps));
    await onResult([...results]);
  }
  return results;
}
