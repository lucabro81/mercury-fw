import { describe, expect, test } from "bun:test";
import { compareRuns, formatComparison } from "./compare.ts";
import type { RunConditions } from "./conditions.ts";
import type { Split } from "./contract.ts";
import type { RunFile, RunResult } from "./main.ts";

const CONDITIONS: RunConditions = { commit: "c1", clean: true, suite: "jira", modelKey: "k", model: "m", provider: "ollama", endpoint: "h", settings: { think: true }, quantization: "q", capabilities: [], skills: { jira: "s1" }, data: "d1" };

/** Another skill body: the variable of a skill comparison. */
const OTHER_SKILL = { skills: { jira: "s2" } };

/** A result of task `id` in `repeat`, passed or not. */
const result = (id: string, repeat: number, passed: boolean, over: Partial<RunResult> = {}): RunResult => ({
  id,
  split: "test" as Split,
  taskType: id.split("-")[0]!,
  hard: passed ? 1 : 0,
  soft: passed ? 1 : 0,
  checks: [],
  turns: [],
  misses: [],
  seconds: 1,
  repeat,
  ...over,
});

/** A run of the tasks `passes` names, each with the pass/fail of every repeat. */
function run(passes: Record<string, boolean[]>, conditions: Partial<RunConditions> = {}): RunFile {
  const results: RunResult[] = [];
  for (const [id, outcomes] of Object.entries(passes)) outcomes.forEach((ok, i) => results.push(result(id, i + 1, ok)));
  return { conditions: { ...CONDITIONS, ...conditions }, results };
}

/** `n` tasks named `prefix-1`…, each passing `k` times out of `k` when `pass`, never otherwise. */
const tasks = (prefix: string, n: number, k: number, pass: boolean) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}-${i + 1}`, Array(k).fill(pass) as boolean[]]));

describe("compareRuns", () => {
  test("two identical runs: no difference, not distinguishable, nothing varied", () => {
    const a = run({ ...tasks("count", 10, 3, true), ...tasks("list", 10, 3, false) });
    const c = compareRuns(a, a);
    expect(c).toMatchObject({ tasks: 20, gain: 0, lower: 0, upper: 0, verdict: "not distinguishable", variable: "none", onlyTest: true });
  });

  test("B passing half the tasks more: more, its bounds around the mean", () => {
    const a = run({ ...tasks("count", 20, 3, true), ...tasks("list", 20, 3, false) });
    const b = run({ ...tasks("count", 20, 3, true), ...tasks("list", 20, 3, true) }, OTHER_SKILL);
    const c = compareRuns(a, b);
    expect(c.gain).toBe(0.5);
    expect(c.verdict).toBe("more");
    expect(c.lower).toBeGreaterThan(0.3);
    expect(c.upper).toBeLessThanOrEqual(0.7);
    expect(c.variable).toBe("skills");
  });

  test("B failing half the tasks more: fewer", () => {
    const a = run({ ...tasks("count", 20, 2, true), ...tasks("list", 20, 2, true) });
    const b = run({ ...tasks("count", 20, 2, true), ...tasks("list", 20, 2, false) }, OTHER_SKILL);
    expect(compareRuns(a, b).verdict).toBe("fewer");
  });

  test("the model as the variable: another model, provider, endpoint, settings, quantization or weights, the same skills", () => {
    const a = run(tasks("count", 2, 1, true));
    for (const other of [{ modelKey: "g", model: "gemma4:31b" }, { provider: "vllm" }, { endpoint: "h2" }, { settings: { think: false } }, { quantization: "Q8_0" }, { weights: "org/m-fp8" }]) {
      expect(compareRuns(a, run(tasks("count", 2, 1, true), other)).variable).toBe("model");
    }
  });

  test("runs that differ in both the model and the skills are refused", () => {
    expect(() => compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { model: "other", ...OTHER_SKILL }))).toThrow(
      "the runs differ in the model and in the skills: compare runs that differ in one of them only",
    );
  });

  test("runs on another commit or another version of the suite are refused, the differences named", () => {
    expect(() => compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { commit: "c2", data: "d2" }))).toThrow(
      "the runs weren't made on the same code and suite (commit, data)",
    );
    expect(() => compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { suite: "confluence" }))).toThrow(
      "the runs weren't made on the same code and suite (suite)",
    );
  });

  test("a run made without a commit is refused, saying so", () => {
    expect(() => compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { commit: "", clean: false, ...OTHER_SKILL }))).toThrow("a run was made without a commit, so nothing says which code ran: commit the app, then run again");
  });

  test("a run on a tree with uncommitted changes is refused, saying so", () => {
    expect(() => compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { clean: false, ...OTHER_SKILL }))).toThrow("a run was made on a tree with uncommitted changes, so its commit isn't the code that ran");
  });

  test("a task's score is the fraction of its repeats that passed", () => {
    const a = run({ "count-1": [true, false, false, true] });
    const b = run({ "count-1": [true, true, true, true] }, OTHER_SKILL);
    expect(compareRuns(a, b)).toMatchObject({ gain: 0.5, repeats: { a: 4, b: 4 } });
  });

  test("the difference per task type", () => {
    const a = run({ ...tasks("count", 4, 1, false), ...tasks("list", 4, 1, true) });
    const b = run({ ...tasks("count", 4, 1, true), ...tasks("list", 4, 1, true) }, OTHER_SKILL);
    expect(compareRuns(a, b).byType).toEqual([
      { taskType: "count", tasks: 4, gain: 1 },
      { taskType: "list", tasks: 4, gain: 0 },
    ]);
  });

  test("the tasks that changed box, and only those", () => {
    const a = run({ "count-1": [true, true, true], "count-2": [false, false, false], "count-3": [true, false, true], "count-4": [true, true, true] });
    const b = run({ "count-1": [true, false, false], "count-2": [true, true, true], "count-3": [false, true, false], "count-4": [true, true, true] }, OTHER_SKILL);
    expect(compareRuns(a, b).boxChanges).toEqual([
      { id: "count-1", taskType: "count", from: "always ✓", to: "mixed" },
      { id: "count-2", taskType: "count", from: "always ✗", to: "always ✓" },
    ]);
  });

  test("the same two files always give the same answer", () => {
    const a = run({ ...tasks("count", 15, 3, true), ...tasks("list", 15, 3, false), "x-1": [true, false, true] });
    const b = run({ ...tasks("count", 15, 3, true), ...tasks("list", 10, 3, true), ...tasks("odd", 5, 3, false), "x-1": [false, false, true] }, OTHER_SKILL);
    expect(compareRuns(a, b)).toEqual(compareRuns(a, b));
  });

  test("only the tasks both runs have are compared; the others are named", () => {
    const a = run({ "count-1": [true], "count-2": [false], "only-a": [true] });
    const b = run({ "count-1": [true], "count-2": [true], "only-b": [false] }, OTHER_SKILL);
    expect(compareRuns(a, b)).toMatchObject({ tasks: 2, gain: 0.5, missing: { a: ["only-a"], b: ["only-b"] } });
  });

  test("a candidate skill against another body is the case the test split matters for; a skill turned off, or a model, isn't", () => {
    expect(compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, OTHER_SKILL)).candidateSkill).toBe(true);
    expect(compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { skills: { jira: "off" } })).candidateSkill).toBe(false);
    expect(compareRuns(run({ "count-1": [true] }), run({ "count-1": [true] }, { model: "g" })).candidateSkill).toBe(false);
  });

  test("results of tasks that couldn't run are counted, as failures", () => {
    const a = run({ "count-1": [true], "count-2": [true] });
    const b: RunFile = { conditions: { ...CONDITIONS, ...OTHER_SKILL }, results: [result("count-1", 1, true), result("count-2", 1, false, { error: "model unreachable" })] };
    expect(compareRuns(a, b)).toMatchObject({ gain: -0.5, errors: { a: 0, b: 1 } });
  });

  test("a run with no conditions (cut short before they were taken) is refused", () => {
    expect(() => compareRuns({ conditions: null, results: [] }, run({ "count-1": [true] }))).toThrow("no conditions");
  });

  test("two runs with no task in common are refused", () => {
    expect(() => compareRuns(run({ "count-1": [true] }), run({ "count-2": [true] }, OTHER_SKILL))).toThrow("no task in common");
  });
});

describe("formatComparison", () => {
  test("what A and B are, the tasks, the cards side by side, the verdict, the types, the box changes, what was left out", () => {
    const a = run({ "count-1": [true, true], "count-2": [false, false], "list-1": [true, true], "only-a": [true, true] });
    const b = run({ "count-1": [true, true], "count-2": [true, true], "list-1": [true, false] }, { skills: { jira: "off" } });
    const lines = formatComparison(compareRuns(a, b, { resamples: 2000 }));
    expect(lines[0]).toBe("A = jira s1 · B = jira off");
    expect(lines[1]).toBe("3 tasks in common, 2 repeats a task in A, 2 in B");
    const line = (cells: string[]) => cells.join("  ");
    expect(lines.slice(3, 8)).toEqual([
      line(["Type ", "Tasks", "A success", "A ✓/~/✗", "B success", "B ✓/~/✗"]),
      line(["count", "    2", "      50%", "  1/0/1", "     100%", "  2/0/0"]),
      line(["list ", "    1", "     100%", "  1/0/0", "      50%", "  0/1/0"]),
      "─".repeat(line(["Type ", "Tasks", "A success", "A ✓/~/✗", "B success", "B ✓/~/✗"]).length),
      line(["Total", "    3", "      67%", "  2/0/1", "      83%", "  2/1/0"]),
    ]);
    expect(lines).toContainEqual(expect.stringMatching(/^On the jira suite, on the same model: A and B can't be told apart, B \+16\.7 points \(95% bounds -\d+\.\d to \+\d+\.\d\), within the noise$/));
    expect(lines).toContain("by task type, B against A: count +50.0 points (2 tasks), list -50.0 points (1 task)");
    expect(lines).toContain("changed box: count-2 (count) always ✗ → always ✓");
    expect(lines).toContain("changed box: list-1 (list) always ✓ → mixed");
    expect(lines).toContain("left out, only in A: only-a");
  });

  test("a model comparison names the models and says the setup is the same", () => {
    const a = run(tasks("count", 20, 3, false));
    const b = run(tasks("count", 20, 3, true), { modelKey: "g", model: "gemma4:31b", quantization: "Q4_K_M" });
    const lines = formatComparison(compareRuns(a, b));
    expect(lines[0]).toBe("A = k (m, q) · B = g (gemma4:31b, Q4_K_M)");
    const served = run(tasks("count", 20, 3, true), { modelKey: "v", model: "qwen", quantization: "", weights: "Qwen/Qwen3.8-27B-FP8" });
    expect(formatComparison(compareRuns(a, served))[0]).toBe("A = k (m, q) · B = v (qwen, weights Qwen/Qwen3.8-27B-FP8)");
    const c = compareRuns(a, b);
    expect(lines).toContain(`On the jira suite, with the same setup: B solves 100.0 points more than A, at least +${(c.lower * 100).toFixed(1)} (95% bounds +${(c.lower * 100).toFixed(1)} to +${(c.upper * 100).toFixed(1)}): beyond the noise`);
  });

  test("fewer is said as fewer, by its upper bound", () => {
    const a = run(tasks("count", 30, 2, true));
    const b = run(tasks("count", 30, 2, false), OTHER_SKILL);
    const c = compareRuns(a, b);
    expect(formatComparison(c)).toContain(`On the jira suite, on the same model: B solves 100.0 points fewer than A, at least ${(-c.upper * 100).toFixed(1)} (95% bounds ${(c.lower * 100).toFixed(1)} to ${(c.upper * 100).toFixed(1)}): beyond the noise`);
  });

  test("the test-split warning only for a candidate skill; the A/A note; failed runs", () => {
    const train = (conditions: Partial<RunConditions> = {}): RunFile => ({ conditions: { ...CONDITIONS, ...conditions }, results: [result("count-1", 1, true, { split: "train" }), result("count-2", 1, false, { error: "stalled" })] });
    const same = formatComparison(compareRuns(train(), train()));
    expect(same).toContain("note: both runs had the same model and skills (an A/A comparison: it shows the noise)");
    expect(same).toContain("warning: 1 result couldn't run in A and 1 in B, counted as failures");
    expect(same.some((l) => l.includes("test split"))).toBe(false);
    expect(formatComparison(compareRuns(train(), train(OTHER_SKILL)))).toContain("warning: not every task is in the test split, where a trained skill must be judged");
    expect(formatComparison(compareRuns(train(), train({ model: "g" }))).some((l) => l.includes("test split"))).toBe(false);
  });

  test("one repeat and one task are said in the singular", () => {
    const one: RunFile = { conditions: CONDITIONS, results: [result("count-1", 1, true)] };
    expect(formatComparison(compareRuns(one, one))[1]).toBe("1 task in common, 1 repeat a task in A, 1 in B");
  });

  // A run cut short keeps its conditions and fewer repeats of some tasks; its scores then weigh unevenly.
  test("repeats that differ from task to task, or between the runs, are warned about", () => {
    const even = run({ "count-1": [true, true, true], "count-2": [true, true, true] });
    const cut = run({ "count-1": [true, true, true], "count-2": [true] }, OTHER_SKILL);
    expect(formatComparison(compareRuns(even, cut))).toContain("warning: tasks were run a different number of times (A 3, B 1 to 3): a run cut short weighs its tasks unevenly");
    expect(formatComparison(compareRuns(even, run({ "count-1": [true, false, true], "count-2": [true, true, false] }, OTHER_SKILL))).filter((l) => l.includes("different number of times"))).toEqual([]);
  });

  // A handful of tasks that all moved the same way leave the bootstrap no spread: any difference looks certain.
  test("fewer than 30 tasks in common are warned about, 30 or more aren't", () => {
    expect(formatComparison(compareRuns(run(tasks("count", 3, 1, false)), run(tasks("count", 3, 1, true), OTHER_SKILL)))).toContain(
      "warning: only 3 tasks in common: fewer than 30 can't tell a difference from noise, whatever the bounds say",
    );
    expect(formatComparison(compareRuns(run(tasks("count", 30, 1, false)), run(tasks("count", 30, 1, true), OTHER_SKILL))).filter((l) => l.includes("tasks in common:"))).toEqual([]);
  });
});
