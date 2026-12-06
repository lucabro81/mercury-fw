/**
 * The `model-bench` command line, declared with commander: parsing and
 * validation happen here, before anything runs; what a command does is the
 * handler passed in (`main.ts`).
 */
import { Command, CommanderError, InvalidArgumentError, Option, type OutputConfiguration } from "commander";
import type { Split } from "./contract.ts";
import type { TrainOptions } from "./train.ts";
import type { UpdateOptions } from "./update-skillopt.ts";

/** What `run` was asked for. */
export type RunOptions = {
  /** The suites to run, in their order. */
  suites: string[];
  /** The models.yaml keys of the models to run. */
  models: string[];
  /** A candidate skill's file: its body, or a whole `SKILL.md`. */
  skill?: string;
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
  /** `model-bench run`; returns the exit code. */
  run: (opts: RunOptions) => Promise<number>;
  /** `model-bench compare`; returns the exit code. */
  compare: (opts: CompareOptions) => Promise<number>;
  /** `model-bench train`; returns the exit code. */
  train: (opts: TrainOptions) => Promise<number>;
  /** `model-bench update-skillopt`; returns the exit code. */
  updateSkillOpt: (opts: UpdateOptions) => Promise<number>;
};

/** The command line, bound to `handlers`; a command's exit code lands in `result`. */
function buildProgram(handlers: ProgramHandlers, result: { code: number }): Command {
  const program = new Command("model-bench").description(
    "Scores a model on a suite of tasks, and trains a skill: the tasks run as real Mercury turns on the configured model, the suite's CLIs answered by fixtures.",
  );

  program
    .command("run")
    .description("Runs every combination of the suites and models given (or, on one suite, of the models and setups), each task once or --repeat times, and prints each combination's scorecard; a rerun on the same --out picks up where it stopped.")
    .argument("<suites>", "the suites, by the name of their folder in suites/ (jira for suites/jira), comma-separated", (value: string) => value.split(",").map((s) => s.trim()))
    .option("--skill <file>", "a candidate for the suite's one skill: its body, or a whole SKILL.md with the skill's own name and description")
    .requiredOption("--models <keys>", "the models to run, by their key in models.yaml, comma-separated", (value: string) => value.split(",").map((k) => k.trim()))
    .option("--setup <skills>", "a setup: skill=on|off|<candidate file>, comma-separated; the skills not named are on (repeatable)", (value: string, previous: string[] = []) => [...previous, value])
    .addOption(new Option("--split <split>", "only the tasks of this split").choices(["train", "val", "test"]))
    .option("--task <ids...>", "only these tasks, in this order")
    .option("--out <dir>", "the folder for each combination's results and detail (default: results/<suites>-<time>); rerun on it to resume")
    .option("--repeat <n>", "run every task n times", positiveInteger)
    .addOption(new Option("--skillopt-out <dir>", "write what SkillOpt reads of the run into this folder, and no --out of its own (used by train; one combination, not with --repeat)").conflicts("repeat"))
    .addHelpText("after", "\nExamples:\n  model-bench run jira,confluence --models qwen3.8,gemma4 --repeat 3\n  model-bench run jira --models qwen3.8 --setup jira=on --setup jira=off --out results/jira-skill")
    .action(async (suites: string[], opts: { models: string[]; skill?: string; setup?: string[]; split?: Split; task?: string[]; out?: string; repeat?: number; skilloptOut?: string }) => {
      result.code = await handlers.run({
        suites,
        models: opts.models,
        ...(opts.skill === undefined ? {} : { skill: opts.skill }),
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
    .addHelpText("after", "\nExamples:\n  model-bench compare results/dec/jira__qwen3.8__jira-on.json results/dec/jira__gemma4__jira-on.json\n  model-bench compare results/dec/jira__qwen3.8__jira-on.json results/dec/jira__qwen3.8__jira-off.json")
    .action(async (a: string, b: string) => {
      result.code = await handlers.compare({ a, b });
    });

  program
    .command("train")
    .description(
      "Trains the skill of a suite's plugins with SkillOpt (run with uv, pinned in skillopt.json): its rollouts are this bench's runs on --model, which is also its optimizer unless --config sets another. Writes the trained SKILL.md into the output folder, never into the plugin.",
    )
    .argument("<suite>", "the suite, by the name of its folder in suites/")
    .requiredOption("--model <key>", "the model the skill runs on, by its key in models.yaml: the rollouts' and, unless --config says otherwise, the optimizer")
    .option("--config <file>", "SkillOpt settings over skillopt-defaults.yaml (epochs, batch size, gate, the optimizer model and its endpoint or API key)")
    .option("--out <dir>", "a new or empty output folder (default: results/train-<suite>-<time>)")
    .addHelpText("after", "\nExamples:\n  model-bench train jira\n  model-bench train jira --config my-training.yaml --out results/jira-try-1")
    .action(async (suite: string, opts: { model: string; config?: string; out?: string }) => {
      result.code = await handlers.train({
        suite,
        model: opts.model,
        ...(opts.config === undefined ? {} : { config: opts.config }),
        ...(opts.out === undefined ? {} : { out: opts.out }),
      });
    });

  program
    .command("update-skillopt")
    .description(
      "Moves the SkillOpt pin (skillopt.json) to a new commit, after the adapter's smoke check and its tests pass on it; a commit that fails either leaves the pin where it was.",
    )
    .option("--ref <ref>", "a branch, a tag or a full commit of SkillOpt's repository", "main")
    .addHelpText("after", "\nExamples:\n  model-bench update-skillopt\n  model-bench update-skillopt --ref v0.2.0")
    .action(async (opts: { ref: string }) => {
      result.code = await handlers.updateSkillOpt(opts.ref === "main" ? {} : { ref: opts.ref });
    });

  return program;
}

/** Runs `model-bench` on `argv` (the arguments after the command name) and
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
