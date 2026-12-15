/**
 * Runs a suite's tasks and scores them: each task in a fresh conversation and
 * a folder of its own, on what the suite composes for it, with a fake CLI
 * answering from the task's fixtures and then the suite's, and the candidate
 * skills in the plugins.
 * A task's turns are read and checked the way an e2e case's are
 * (`turnFromDump`, `createExpect`): `hard` is 1 when every check passed,
 * `soft` the fraction that did. What opens a conversation is injected; the
 * real one composes Mercury (`mercury-conversation.ts`).
 */
import { createExpect, turnFromDump, type Check, type Turn } from "@mercury-fw/cli/e2e";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "@mercury-fw/plugin-types";
import { applySuiteEnv } from "./clean-env.ts";
import type { Bench, Composition, Fixture, Fixtures, Split, Suite, SuiteRun, Task } from "./contract.ts";
import { createFakeCli } from "./fixtures.ts";
import type { ModelEntry } from "./models.ts";
import { skillNames, withSkillIn, type SkillState } from "./skill-override.ts";

/** A conversation with Mercury: each turn's `/dump` steps and its final reply. */
export type Conversation = {
  send: (text: string) => Promise<{ steps: unknown[]; text: string }>;
  close: () => Promise<void>;
};

export type HarnessDeps = {
  /** Opens a conversation with Mercury made of `composition` alone on `model`, its data under `dir`. */
  open: (composition: Composition, dir: string, model: ModelEntry) => Promise<Conversation>;
  /** Makes a task's folder, and returns its path. */
  makeDir: () => Promise<string>;
  /** Writes `files` (path in the folder to content) into the folder `dir`. */
  writeFiles: (dir: string, files: Record<string, string>) => Promise<void>;
  removeDir: (dir: string) => Promise<void>;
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
  /** The requests the suite's stand-ins had no answer for, in words, in order. */
  misses: string[];
  seconds: number;
  /** Why the task stopped before its checks, when it did. */
  error?: string;
};

/** What a task id may be: safe as a file name, and as SkillOpt's `predictions/<id>/` folder (at most 128 characters, no `..`). */
const SAFE_ID = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** The tasks to run: those of `split` when given, those named in `ids` in
 * their order when given, every task otherwise. Throws on a task id that's
 * repeated or unsafe as a file name, on a task that can't run (no turns, a
 * first turn needing one before it, a file outside its folder), and on an
 * id that isn't there or is named twice. */
export function selectTasks(tasks: Task[], { split, ids }: { split?: Split; ids?: string[] }): Task[] {
  const byId = new Map<string, Task>();
  for (const t of tasks) {
    if (!SAFE_ID.test(t.id)) throw new Error(`the task id "${t.id}" isn't safe as a file name`);
    if (byId.has(t.id)) throw new Error(`two tasks have the id "${t.id}"`);
    if (t.turns.length === 0) throw new Error(`the task "${t.id}" has no turns`);
    if (typeof t.turns[0] !== "string") throw new Error(`the task "${t.id}" starts with a function turn, which needs a turn before it`);
    const outside = Object.keys(t.files ?? {}).find((p) => p.startsWith("/") || p.split("/").includes(".."));
    if (outside !== undefined) throw new Error(`the task "${t.id}" has a file outside its folder: ${outside}`);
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

/** A bench for composing outside a task, to read the plugins' skills: nothing runs on it, and its folder isn't there. */
const NO_TASK: Bench = {
  runCli: async () => ({ ok: false, exitCode: 1, error: "no CLI outside a task" }),
  miss: () => {},
  dir: join(tmpdir(), "model-bench-no-task"),
};

/** Every plugin of `composition`, the one keeping the conversation last. */
export const pluginsOf = ({ plugins, conversation }: Composition): Plugin[] => (conversation === undefined ? plugins : [...plugins, conversation]);

/** What `suite` composes on `bench`, the plugins' skills in `states`, the
 * environment left with the suite's own values for the plugins to build on.
 * Throws when it has no plugin, two with one name, or `states` names a skill
 * no plugin has. */
export function composeSuite(suite: Suite, states: SkillStates, bench: Bench = NO_TASK): Composition {
  applySuiteEnv(suite.env);
  const composition = suite.compose(bench);
  if (composition.plugins.length === 0) throw new Error("the suite composes no plugin");
  let plugins = pluginsOf(composition);
  const twice = plugins.find((p, i) => plugins.findIndex((q) => q.name === p.name) !== i);
  if (twice !== undefined) throw new Error(`the suite composes two plugins named "${twice.name}"`);
  for (const [skill, state] of Object.entries(states)) plugins = withSkillIn(plugins, skill, state);
  const count = composition.plugins.length;
  return { ...composition, plugins: plugins.slice(0, count), ...(composition.conversation === undefined ? {} : { conversation: plugins[count]! }) };
}

/** Runs `task` on what `suite` composes for it, the plugins' skills in `states`. */
async function runTask(suite: Suite, task: Task, states: SkillStates, model: ModelEntry, deps: HarnessDeps): Promise<TaskResult> {
  const started = deps.now();
  const misses: string[] = [];
  const miss = (what: string) => void misses.push(what);
  const turns: SentTurn[] = [];
  let checks: Check[];
  let error: string | undefined;
  const dir = await deps.makeDir();
  try {
    // The fixtures and the composition are the suite's own code: one that
    // throws here fails its task, not the batch.
    const cli = createFakeCli([...fixturesOf(task.fixtures), ...fixturesOf(suite.fixtures)], miss);
    const composition = composeSuite(suite, states, { runCli: cli.run, miss, dir });
    if (task.files !== undefined) await deps.writeFiles(dir, task.files);
    const conversation = await deps.open(composition, dir, model);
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
    for (const name of skillNames(pluginsOf(composeSuite(suite, {})))) {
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
    await deps.removeDir(dir);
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
    misses,
    seconds: (deps.now() - started) / 1000,
    ...(error === undefined ? {} : { error }),
  };
}

/** Runs `tasks` one after the other on `model`, with the suite's plugins' skills in
 * `states`, handing the results so far to `onResult` after each. A task that
 * fails is scored 0, never stops the batch; plugins that can't be composed as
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
  composeSuite(suite, states);
  const results: TaskResult[] = [];
  for (const task of tasks) {
    results.push(await runTask(suite, task, states, model, deps));
    await onResult([...results]);
  }
  return results;
}
