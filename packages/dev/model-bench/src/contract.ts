/**
 * What a suite gives the bench: the default export of its `index.ts`. What
 * Mercury is composed of for its tasks (the plugins, and whatever else they
 * need: the conversation, the stores), what stands in for the services those
 * plugins reach, and the tasks a model is scored on. A task's turns and
 * checks are an e2e case's (`@mercury-fw/cli/e2e`), so one is written the
 * same way.
 */
import type { Expect, Run, TurnText } from "@mercury-fw/cli/e2e";

// What a task's checks are written with, for a suite to import from here.
export type { Call, Expect, Run, TurnText } from "@mercury-fw/cli/e2e";
import type { runCli } from "@mercury-fw/cli-engine";
import type { ConversationStorePlugin, VectorIndexPlugin } from "@mercury-fw/channel-types";
import type { MercuryModels } from "@mercury-fw/core";
import type { CliResult, Plugin } from "@mercury-fw/plugin-types";

/** A task's run as its checks get it: the turns, and each skill of the suite
 * in the state the run's setup put it (a candidate in place of its body is
 * still a skill the model can load), so a check about a skill can follow it. */
export type SuiteRun = Run & { skills: Record<string, "on" | "off" | "candidate"> };

/** The CLI runner a plugin is built on. */
export type RunCli = typeof runCli;

/** What the bench hands a suite to compose Mercury with, anew for every task. */
export type Bench = {
  /** The fake CLI, for a plugin that runs one: it answers from the fixtures. */
  runCli: RunCli;
  /**
   * Says that a stand-in of the suite's own (a fake API client, say) got a
   * request it has no answer for, in words (`GET /orders?late=true`). The
   * report lists it: it's a hole in the suite, not the model's mistake. The
   * fake CLI reports the commands no fixture answers the same way.
   */
  miss: (what: string) => void;
  /** The task's own folder, with the task's `files` in it, removed when the
   * task ends. `compose` only names paths in it: it's also called to read the
   * plugins' skills, when there's no folder. */
  dir: string;
};

/** What Mercury is composed of for a task. Nothing is added to it: without a
 * `conversation`, each turn reads only itself. */
export type Composition = {
  /** The plugins the task needs, wrapped as an app's config wraps them; a
   * setup turns their skills on or off. */
  plugins: Plugin[];
  /** The plugin keeping the conversation (`conversationWindow()`), not listed in `plugins` too. */
  conversation?: Plugin;
  /** For a plugin that needs one: what it finds by meaning. */
  vectorIndex?: VectorIndexPlugin;
  /** For a plugin that needs one: the past conversations. */
  conversationStore?: ConversationStorePlugin;
  /** The embedding model, with a vector index (`ollama({ name, host }).embedding("nomic-embed-text")` from `@mercury-fw/provider-ollama`, the server's address from the suite's `env`; when it's the server the model runs on, the two share it). */
  embedding?: NonNullable<MercuryModels["embedding"]>;
};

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
  /** Files in the task's folder when it starts, by their path in it (`wiki/curated/projects.md`). */
  files?: Record<string, string>;
  check: (run: SuiteRun, expect: Expect) => void;
};

/** What a suite's `index.ts` exports by default. */
export type Suite = {
  /** What Mercury is composed of, made anew for every task. */
  compose: (bench: Bench) => Composition;
  /** The variables the suite's plugins read, with values standing in for an
   * app's (`JIRA_SITE_URL`). The app's own never reach a run: a plugin whose
   * variable isn't here is as in an app that doesn't set it. */
  env?: Record<string, string>;
  /** What the fake CLI answers; none for a suite whose plugins run no CLI. */
  fixtures?: Fixtures;
  tasks: Task[];
};

/** Types a suite's `index.ts` default export. */
export function defineSuite(suite: Suite): Suite {
  return suite;
}
