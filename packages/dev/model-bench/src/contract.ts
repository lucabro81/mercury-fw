/**
 * What a suite gives the bench: the default export of its
 * `suites/<name>/index.ts`. The plugins the task needs, built on the CLI
 * runner the bench hands in, the fixtures that runner answers from, and the
 * tasks a model is scored on. A task's turns and checks are an e2e case's
 * (`@mercury-fw/cli/e2e`), so one is written the same way.
 */
import type { Expect, Run, TurnText } from "@mercury-fw/cli/e2e";

// What a task's checks are written with, for a suite to import from here.
export type { Call, Expect, Run, TurnText } from "@mercury-fw/cli/e2e";
import type { runCli } from "@mercury-fw/cli-engine";
import type { CliResult, Plugin } from "@mercury-fw/plugin-types";

/** A task's run as its checks get it: the turns, and each skill of the suite
 * in the state the run's setup put it (a candidate in place of its body is
 * still a skill the model can load), so a check about a skill can follow it. */
export type SuiteRun = Run & { skills: Record<string, "on" | "off" | "candidate"> };

/** The CLI runner a plugin is built on. */
export type RunCli = typeof runCli;

/**
 * One answer of the fake CLI: the command it answers and what it prints.
 * The model writes the same command many ways (flag order, quoting), so a
 * fixture matches on the parsed argv, not on the line.
 */
export type Fixture = {
  /** The binary it answers, by name (`jira`), wherever it's installed; any binary when absent. */
  binary?: string;
  /** The leading arguments, the subcommand: `["issue", "search"]`. */
  command: string[];
  /** Conditions on the positional arguments after the command, in order. */
  args?: Array<string | RegExp>;
  /** Conditions on flags: `true` present, `false` absent, a string the exact
   * value, a pattern the value matching. */
  flags?: Record<string, string | RegExp | boolean>;
  /** Flags that take no value, so the token after one stays a positional
   * (without this, `--unassign KAN-4` reads KAN-4 as the flag's value). */
  switches?: string[];
  /** What the CLI answers: a fixed result, or one computed from the call
   * (applying `--select` or paging the way the real CLI does), undefined when
   * this fixture can't answer it after all (the next one is tried). */
  result: CliResult | ((call: FixtureCall) => CliResult | undefined);
};

/** Fixtures as given: a list, or a function making a fresh one for each task
 * (for fixtures holding state, like an issue a transition moves). */
export type Fixtures = Fixture[] | (() => Fixture[]);

/** A command as a fixture's result function sees it: the whole argv, and the
 * positionals and flags after the fixture's `command` (a flag without a value
 * is `true`). */
export type FixtureCall = { args: string[]; positionals: string[]; flags: Record<string, string | true> };

/** The splits: tasks to tune a skill on, to accept a change by, and to measure it on. */
export type Split = "train" | "val" | "test";

/** One task: the turns sent in a fresh session, and the checks on them. */
export type Task = {
  /** Unique within the suite, safe as a file name. */
  id: string;
  split: Split;
  /** The kind of task, shown next to its result in the report: tasks of the same kind share one. */
  taskType: string;
  turns: TurnText[];
  /** Fixtures for this task only, tried before the suite's own. */
  fixtures?: Fixtures;
  /** Notes in the wiki when the task starts, by vault-relative path (`curated/projects.md`). */
  vault?: Record<string, string>;
  check: (run: SuiteRun, expect: Expect) => void;
};

/** What a suite's `index.ts` exports by default. */
export type Suite = {
  /** The plugins the task needs, built on `runCliFn`, wrapped as an app's
   * config wraps them; their skills are the ones a setup turns on or off. */
  plugins: (runCliFn: RunCli) => Plugin[];
  fixtures: Fixtures;
  tasks: Task[];
};

/** Types a suite's `index.ts` default export. */
export function defineSuite(suite: Suite): Suite {
  return suite;
}
