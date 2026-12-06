import { describe, expect, test } from "bun:test";
import { runProgram, type CompareOptions, type RunOptions } from "./program.ts";
import type { TrainOptions } from "./train.ts";
import type { UpdateOptions } from "./update-skillopt.ts";

/** Runs `argv` with handlers returning `code` (or throwing `throws`), collecting what each got and what was written. */
async function parse(argv: string[], { code = 0, throws }: { code?: number; throws?: string } = {}) {
  let received: RunOptions | undefined;
  let compared: CompareOptions | undefined;
  let trained: TrainOptions | undefined;
  let updated: UpdateOptions | undefined;
  let err = "";
  const answer = async () => {
    if (throws !== undefined) throw new Error(throws);
    return code;
  };
  const exit = await runProgram(
    argv,
    {
      run: async (opts) => {
        received = opts;
        return answer();
      },
      compare: async (opts) => {
        compared = opts;
        return answer();
      },
      train: async (opts) => {
        trained = opts;
        return answer();
      },
      updateSkillOpt: async (opts) => {
        updated = opts;
        return answer();
      },
    },
    { writeErr: (s) => void (err += s), writeOut: () => {} },
  );
  return { received, compared, trained, updated, exit, err };
}

describe("model-bench run", () => {
  test("a suite alone: every task, its own skill, a printed report", async () => {
    const { received, exit } = await parse(["run", "jira", "--models", "q"]);
    expect(received).toEqual({ suites: ["jira"], models: ["q"] });
    expect(exit).toBe(0);
  });

  test("a split, tasks and a folder for the results", async () => {
    const { received } = await parse(["run", "jira", "--models", "q", "--split", "val", "--task", "a", "b", "--out", "out/jira-try"]);
    expect(received).toEqual({ suites: ["jira"], models: ["q"], split: "val", ids: ["a", "b"], out: "out/jira-try" });
  });

  test("--skill isn't run's: a candidate goes in a --setup", async () => {
    const { received, exit, err } = await parse(["run", "jira", "--models", "q", "--skill", "x.md"]);
    expect([received, exit]).toEqual([undefined, 1]);
    expect(err).toContain("unknown option '--skill'");
  });

  test("--repeat takes a whole number of runs", async () => {
    const { received } = await parse(["run", "jira", "--models", "q", "--repeat", "3"]);
    expect(received).toEqual({ suites: ["jira"], models: ["q"], repeat: 3 });
  });

  test("a --repeat that isn't a whole number of at least 1 is refused before anything runs", async () => {
    for (const value of ["0", "-1", "2.5", "three"]) {
      const { received, exit, err } = await parse(["run", "jira", "--models", "q", "--repeat", value]);
      expect([received, exit]).toEqual([undefined, 1]);
      expect(err).toContain("--repeat");
    }
  });

  test("--setup, repeated: every setup in its order", async () => {
    const { received } = await parse(["run", "jira", "--models", "q", "--setup", "jira=on", "--setup", "jira=off,confluence=x.md"]);
    expect(received).toEqual({ suites: ["jira"], models: ["q"], setups: ["jira=on", "jira=off,confluence=x.md"] });
  });

  test("--skillopt-out: a folder for what SkillOpt reads of the run", async () => {
    const { received } = await parse(["run", "jira", "--models", "q", "--task", "a", "--skillopt-out", "out/step/rollout"]);
    expect(received).toEqual({ suites: ["jira"], models: ["q"], ids: ["a"], skilloptOut: "out/step/rollout" });
  });

  test("--skillopt-out with --repeat is refused: SkillOpt runs every task once a step", async () => {
    const { received, exit, err } = await parse(["run", "jira", "--models", "q", "--repeat", "2", "--skillopt-out", "out"]);
    expect([received, exit]).toEqual([undefined, 1]);
    expect(err).toContain("cannot be used with option '--repeat <n>'");
  });

  test("a split that isn't one is refused before anything runs", async () => {
    const { received, exit, err } = await parse(["run", "jira", "--models", "q", "--split", "dev"]);
    expect(received).toBeUndefined();
    expect(exit).not.toBe(0);
    expect(err).toContain("Allowed choices are train, val, test");
  });

  test("several suites, comma-separated, in their order", async () => {
    const { received } = await parse(["run", "jira,confluence", "--models", "q"]);
    expect(received).toEqual({ suites: ["jira", "confluence"], models: ["q"] });
  });

  test("--models: the models.yaml keys, comma-separated, in their order", async () => {
    const { received } = await parse(["run", "jira", "--models", "qwen3.8,gemma4"]);
    expect(received).toEqual({ suites: ["jira"], models: ["qwen3.8", "gemma4"] });
  });

  test("a missing --models is refused before anything runs", async () => {
    const { received, exit, err } = await parse(["run", "jira"]);
    expect([received, exit]).toEqual([undefined, 1]);
    expect(err).toContain("required option '--models <keys>' not specified");
  });

  test("a missing suite is refused", async () => {
    const { received, exit, err } = await parse(["run", "--models", "q"]);
    expect(received).toBeUndefined();
    expect(exit).not.toBe(0);
    expect(err).toContain("missing required argument 'suites'");
  });

  test("the handler's exit code is the command's", async () => {
    expect((await parse(["run", "jira", "--models", "q"], { code: 3 })).exit).toBe(3);
  });

  test("an error the handler throws is written and exits 1", async () => {
    const { exit, err } = await parse(["run", "jira", "--models", "q"], { throws: "no suite \"jira\"" });
    expect(exit).toBe(1);
    expect(err).toBe("no suite \"jira\"\n");
  });

  test("no arguments prints the help as an error", async () => {
    const { exit, err } = await parse([]);
    expect(exit).toBe(1);
    expect(err).toContain("Usage: model-bench");
  });
});

describe("model-bench compare", () => {
  test("two combinations' results files, A and B", async () => {
    const { compared, exit } = await parse(["compare", "results/a.json", "results/b.json"]);
    expect(compared).toEqual({ a: "results/a.json", b: "results/b.json" });
    expect(exit).toBe(0);
  });

  test("one file alone is refused", async () => {
    const { compared, exit, err } = await parse(["compare", "results/a.json"]);
    expect([compared, exit]).toEqual([undefined, 1]);
    expect(err).toContain("missing required argument 'b'");
  });
});

describe("model-bench train", () => {
  test("a suite alone: the defaults, a new folder under results/", async () => {
    const { trained, exit } = await parse(["train", "jira", "--model", "q"]);
    expect([trained, exit]).toEqual([{ suite: "jira", model: "q" }, 0]);
  });

  test("--skill names the skill to train", async () => {
    const { trained } = await parse(["train", "jira", "--model", "q", "--skill", "jira"]);
    expect(trained).toEqual({ suite: "jira", model: "q", skill: "jira" });
  });

  test("a config over the defaults and an output folder", async () => {
    const { trained } = await parse(["train", "jira", "--model", "q", "--config", "train.yaml", "--out", "out/jira"]);
    expect(trained).toEqual({ suite: "jira", model: "q", config: "train.yaml", out: "out/jira" });
  });

  test("a missing --model is refused before anything runs", async () => {
    const { trained, exit, err } = await parse(["train", "jira"]);
    expect([trained, exit]).toEqual([undefined, 1]);
    expect(err).toContain("required option '--model <key>' not specified");
  });

  test("SkillOpt's exit code is the command's", async () => {
    expect((await parse(["train", "jira", "--model", "q"], { code: 2 })).exit).toBe(2);
  });
});

describe("model-bench update-skillopt", () => {
  test("latest main by default, or the --ref given", async () => {
    expect((await parse(["update-skillopt"])).updated).toEqual({});
    expect((await parse(["update-skillopt", "--ref", "v0.3.0"])).updated).toEqual({ ref: "v0.3.0" });
  });
});
