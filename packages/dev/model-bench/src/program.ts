/**
 * The `mfw bench` command line, declared with commander: parsing and
 * validation happen here, before anything runs; what a command does is the
 * handler passed in (`main.ts`).
 */
import { Command, CommanderError, InvalidArgumentError, Option, type OutputConfiguration } from "commander";
import type { Split } from "./contract.ts";
import type { TrainOptions } from "./train.ts";

/** What `run` was asked for. */
export type RunOptions = {
  /** The suites to run, in their order. */
  suites: string[];
  /** The models.yaml keys of the models to run. */
  models: string[];
  /** The `--setup` values: which skills are on, off or a candidate. */
  setups?: string[];
  split?: Split;
  ids?: string[];
  /** The folder for each combination's results (JSON, for comparing runs and
   * resuming one cut short) and detail (text): not stdout, where the core logs too. */
  out?: string;
  /** How many times every task runs; once when absent. */
  repeat?: number;
  /** A folder to write what SkillOpt reads of the run into (the adapter's rollout). */
  skilloptOut?: string;
};

/** A whole number of at least 1, for `--repeat`. */
function positiveInteger(value: string): number {
  if (!/^[1-9]\d*$/.test(value)) throw new InvalidArgumentError("a whole number of at least 1");
  return Number(value);
}

/** What `compare` was asked for: two combinations' results files. */
export type CompareOptions = { a: string; b: string };

export type ProgramHandlers = {
  /** `mfw bench run`; returns the exit code. */
  run: (opts: RunOptions) => Promise<number>;
  /** `mfw bench compare`; returns the exit code. */
  compare: (opts: CompareOptions) => Promise<number>;
  /** `mfw bench train`; returns the exit code. */
  train: (opts: TrainOptions) => Promise<number>;
};

/** The command line, bound to `handlers`; a command's exit code lands in `result`. */
function buildProgram(handlers: ProgramHandlers, result: { code: number }): Command {
  const program = new Command("mfw bench").description(
    "Scores a model on a suite of tasks, and trains a skill: the tasks run as real Mercury turns on the model, the services the suite's plugins reach faked by the suite.",
  );

  program
    .command("run")
    .description("Runs every combination of the suites and models given (or, on one suite, of the models and setups), each task once or --repeat times, and prints each combination's scorecard; a rerun on the same --out picks up where it stopped.")
    .argument("<suites>", "the suites, by name, comma-separated: the app's own (orders for bench/orders/) and its packages' (jira for @mercury-fw/bench-jira)", (value: string) => value.split(",").map((s) => s.trim()))
    .requiredOption("--models <keys>", "the models to run, by their key in bench/models.yaml, comma-separated", (value: string) => value.split(",").map((k) => k.trim()))
    .option("--setup <skills>", "a setup: skill=on|off|<candidate file>, comma-separated; the skills not named are on (repeatable)", (value: string, previous: string[] = []) => [...previous, value])
    .addOption(new Option("--split <split>", "only the tasks of this split").choices(["train", "val", "test"]))
    .option("--task <ids...>", "only these tasks, in this order")
    .option("--out <dir>", "the folder for each combination's results and detail (default: bench/results/<suites>-<time>); rerun on it to resume")
    .option("--repeat <n>", "run every task n times", positiveInteger)
    .addOption(new Option("--skillopt-out <dir>", "write what SkillOpt reads of the run into this folder, and no --out of its own (used by train; one combination, not with --repeat)").conflicts("repeat").hideHelp())
    .addHelpText("after", "\nExamples:\n  mfw bench run jira,confluence --models qwen3.8,gemma4 --repeat 3\n  mfw bench run jira --models qwen3.8 --setup jira=on --setup jira=off --out bench/results/jira-skill")
    .action(async (suites: string[], opts: { models: string[]; setup?: string[]; split?: Split; task?: string[]; out?: string; repeat?: number; skilloptOut?: string }) => {
      result.code = await handlers.run({
        suites,
        models: opts.models,
        ...(opts.setup === undefined ? {} : { setups: opts.setup }),
        ...(opts.split === undefined ? {} : { split: opts.split }),
        ...(opts.task === undefined ? {} : { ids: opts.task }),
        ...(opts.out === undefined ? {} : { out: opts.out }),
        ...(opts.repeat === undefined ? {} : { repeat: opts.repeat }),
        ...(opts.skilloptOut === undefined ? {} : { skilloptOut: opts.skilloptOut }),
      });
    });

  program
    .command("compare")
    .description(
      "How two runs of the same suite differ, when exactly one thing differs between them (the model, or the skills): their cards side by side, how many points of tasks B solves more or fewer than A with the 95% bounds of a bootstrap over tasks, the difference per task type and the tasks that changed box.",
    )
    .argument("<a>", "a combination's results file from run's --out folder")
    .argument("<b>", "another one, differing from A in the model or in the skills only")
    .addHelpText("after", "\nExamples:\n  mfw bench compare bench/results/dec/jira__qwen3.8__jira-on.json bench/results/dec/jira__gemma4__jira-on.json\n  mfw bench compare bench/results/dec/jira__qwen3.8__jira-on.json bench/results/dec/jira__qwen3.8__jira-off.json")
    .action(async (a: string, b: string) => {
      result.code = await handlers.compare({ a, b });
    });

  program
    .command("train")
    .description(
      "Trains the skill of a suite's plugins with SkillOpt (run with uv, which has to be installed): its rollouts are this bench's runs on --model, which is also its optimizer unless --config sets another. Writes the trained SKILL.md into the output folder, never into the plugin.",
    )
    .argument("<suite>", "the suite, by name")
    .option("--skill <name>", "the skill to train, when the suite's plugins have more than one")
    .requiredOption("--model <key>", "the model the skill runs on, by its key in bench/models.yaml: the rollouts' and, unless --config says otherwise, the optimizer")
    .option("--config <file>", "a YAML file of SkillOpt settings over the bench's defaults (epochs, batch size, gate, the optimizer model and its endpoint or API key)")
    .option("--out <dir>", "a new or empty output folder (default: bench/results/train-<suite>-<time>)")
    .addHelpText("after", "\nExamples:\n  mfw bench train jira --model qwen3.8\n  mfw bench train jira --model qwen3.8 --skill jira --config my-training.yaml --out bench/results/jira-try-1")
    .action(async (suite: string, opts: { model: string; skill?: string; config?: string; out?: string }) => {
      result.code = await handlers.train({
        suite,
        model: opts.model,
        ...(opts.skill === undefined ? {} : { skill: opts.skill }),
        ...(opts.config === undefined ? {} : { config: opts.config }),
        ...(opts.out === undefined ? {} : { out: opts.out }),
      });
    });

  return program;
}

/** Runs `mfw bench` on `argv` (the arguments after the command name) and
 * returns the exit code. Commander's own messages go to `output`, and so does
 * the message of an error a command throws. */
export async function runProgram(argv: string[], handlers: ProgramHandlers, output?: OutputConfiguration): Promise<number> {
  const result = { code: 0 };
  const program = buildProgram(handlers, result);
  const writeErr = output?.writeErr ?? ((s: string) => process.stderr.write(s));
  const configure = (cmd: Command): void => {
    cmd.exitOverride();
    if (output !== undefined) cmd.configureOutput(output);
    cmd.commands.forEach(configure);
  };
  configure(program);
  if (argv.length === 0) {
    program.outputHelp({ error: true });
    return 1;
  }
  try {
    await program.parseAsync(argv, { from: "user" });
    return result.code;
  } catch (err) {
    if (err instanceof CommanderError) return err.exitCode;
    writeErr(`${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  }
}
