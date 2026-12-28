import { describe, expect, test } from "bun:test";
import type { RunConditions } from "./conditions.ts";
import type { RunResult } from "./main.ts";
import { formatScorecard, scorecard } from "./scorecard.ts";

/** A result of `id` in `repeat`, passed or not, with its soft score and time. */
const result = (id: string, taskType: string, repeat: number, passed: boolean, over: Partial<RunResult> = {}): RunResult => ({
  id,
  split: "test",
  taskType,
  hard: passed ? 1 : 0,
  soft: passed ? 1 : 0,
  checks: [],
  turns: [],
  misses: [],
  seconds: 10,
  repeat,
  ...over,
});

/** `id` run once a repeat, `passes` saying which repeats passed. */
const runs = (id: string, taskType: string, passes: boolean[], over: Partial<RunResult> = {}) => passes.map((p, i) => result(id, taskType, i + 1, p, over));

const CONDITIONS: RunConditions = {
  commit: "abc1234def",
  clean: true,
  suite: "jira",
  modelKey: "q",
  model: "qwen3.8:27b",
  provider: "ollama",
  endpoint: "http://h",
  settings: { think: true },
  quantization: "Q4_K_M",
  capabilities: [],
  skills: { jira: "s" },
  data: "d",
};

describe("scorecard", () => {
  test("each task in its box: always passed, mixed, never passed; success the mean of the tasks' pass rates", () => {
    const card = scorecard([...runs("a", "count", [true, true, true]), ...runs("b", "count", [true, false, false]), ...runs("c", "count", [false, false, false])]);
    expect(card.total).toMatchObject({ taskType: "Total", tasks: 3, always: 1, mixed: 1, never: 1 });
    expect(card.total.success).toBeCloseTo(4 / 9, 10);
    expect(card.repeats).toBe(3);
    expect(card.unstable).toEqual([{ id: "b", passes: 1, runs: 3 }]);
    expect(card.neverSolved).toEqual(["c"]);
  });

  test("a row per task type, in name order, and the total over every task", () => {
    const card = scorecard([...runs("l1", "list", [true]), ...runs("c1", "count", [false]), ...runs("c2", "count", [true])]);
    expect(card.rows.map((r) => [r.taskType, r.tasks, r.success])).toEqual([
      ["count", 2, 0.5],
      ["list", 1, 1],
    ]);
    expect([card.total.tasks, card.total.success]).toEqual([3, 2 / 3]);
  });

  test("soft is the mean of every result's soft score, time the mean of every result's seconds", () => {
    const card = scorecard([result("a", "t", 1, true, { soft: 1, seconds: 10 }), result("a", "t", 2, false, { soft: 0.5, seconds: 30 })]);
    expect(card.total.soft).toBe(0.75);
    expect(card.total.seconds).toBe(20);
  });

  test("the interval is the same for the same results, holds the mean, and is a point for one task", () => {
    const results = [...runs("a", "t", [true, true, false]), ...runs("b", "t", [false, false, true]), ...runs("c", "t", [true, true, true]), ...runs("d", "t", [false, false, false])];
    const one = scorecard(results).total;
    const again = scorecard(results).total;
    expect([one.lower, one.upper]).toEqual([again.lower, again.upper]);
    expect(one.lower).toBeLessThanOrEqual(one.success);
    expect(one.upper).toBeGreaterThanOrEqual(one.success);
    expect(one.lower).toBeLessThan(one.upper);
    const single = scorecard(runs("a", "t", [true, false, true])).total;
    expect([single.lower, single.upper]).toEqual([2 / 3, 2 / 3]);
  });

  test("the unstable and never-solved lists keep the tasks' order", () => {
    const card = scorecard([...runs("z", "t", [false, true]), ...runs("y", "t", [false, false]), ...runs("x", "t", [true, false]), ...runs("w", "t", [false, false])]);
    expect(card.unstable.map((u) => u.id)).toEqual(["z", "x"]);
    expect(card.neverSolved).toEqual(["y", "w"]);
  });

  test("the requests the stand-ins couldn't answer and the results that couldn't run are counted", () => {
    const card = scorecard([
      result("a", "t", 1, true, { misses: ["jira issue x", "jira sprint list"] }),
      result("b", "t", 1, false, { error: "model unreachable" }),
      result("c", "t", 1, false, { misses: ["GET /board"] }),
    ]);
    expect([card.misses, card.errors]).toEqual([3, 1]);
  });
});

describe("formatScorecard", () => {
  // The lines' layout: the cells padded as the header is.
  const row = (type: string, tasks: number, success: string, always: number, mixed: number, never: number, soft: string, time: string) =>
    [type.padEnd(5), String(tasks).padStart(5), success.padEnd(14), String(always).padStart(8), String(mixed).padStart(5), String(never).padStart(8), soft.padStart(4), time.padStart(9)].join("  ");
  const header = ["Type".padEnd(5), "Tasks", "Success".padEnd(14), "Always ✓", "Mixed", "Always ✗", "Soft", "Time/task"].join("  ");

  test("the conditions, the table per type and in total, the unstable tasks, the validity, the legend", () => {
    const results = [...runs("c1", "count", [true, true, true]), ...runs("l1", "list", [true, false, false], { soft: 0.5, seconds: 20 }).map((r, i) => (i === 0 ? { ...r, soft: 1 } : r))];
    expect(formatScorecard({ suite: "jira", setup: "jira on", conditions: CONDITIONS, results })).toEqual([
      "Suite jira · q = qwen3.8:27b (Q4_K_M, think on, default sampling)",
      "Skills: jira on · 2 tasks × 3 repeats · commit abc1234",
      "",
      header,
      row("count", 1, "100% [100–100]", 1, 0, 0, "100%", "10s"),
      row("list", 1, "33% [33–33]", 0, 1, 0, "67%", "20s"),
      "─".repeat(header.length),
      row("Total", 2, "67% [33–100]", 1, 1, 0, "83%", "15s"),
      "",
      "Unstable (mixed): l1 (1/3)",
      "Validity: 0 requests without an answer · 0 tasks that couldn't run",
      "",
      "Success   tasks solved whole (every check), mean over repeats, [95% interval]",
      "Always ✓  solved in every repeat: strong and reliable",
      "Mixed     solved in some repeats only: capable but unstable",
      "Always ✗  never solved",
      "Soft      share of checks passed: high with a low Success = close but wrong; comparable within a suite only",
    ]);
  });

  test("the weights are said when the server tells them, in place of a quantization it doesn't", () => {
    const line = (over: object) => formatScorecard({ suite: "jira", setup: "s", conditions: { ...CONDITIONS, ...over }, results: runs("a", "t", [true]) })[0];
    expect(line({ quantization: "", weights: "Qwen/Qwen3.8-27B-FP8" })).toContain("(weights Qwen/Qwen3.8-27B-FP8, think ");
    expect(line({ weights: "org/m" })).toContain("(Q4_K_M, weights org/m, think ");
  });

  test("the sampling an entry sets, think off and an unknown quantization are said", () => {
    const conditions = { ...CONDITIONS, settings: { think: false, temperature: 0.7, topK: 40 }, quantization: "" };
    expect(formatScorecard({ suite: "jira", setup: "jira off", conditions, results: runs("a", "t", [true]) })[0]).toBe(
      "Suite jira · q = qwen3.8:27b (quantization unknown, think off, temperature 0.7, topK 40)",
    );
  });

  test("lists past five end with how many more; an empty list isn't printed", () => {
    const results = ["a", "b", "c", "d", "e", "f", "g"].flatMap((id) => runs(id, "t", [false, false]));
    const lines = formatScorecard({ suite: "jira", setup: "jira on", conditions: CONDITIONS, results });
    expect(lines).toContain("Never solved: a, b, c, d, e … and 2 more");
    expect(lines.some((l) => l.startsWith("Unstable"))).toBe(false);
  });

  test("a validity line with holes or failures warns", () => {
    const results = [result("a", "t", 1, true, { misses: ["jira x"] }), result("b", "t", 1, false, { error: "e" }), result("c", "t", 1, false, { error: "e" })];
    expect(formatScorecard({ suite: "jira", setup: "jira on", conditions: CONDITIONS, results })).toContain(
      "Validity: 1 request without an answer · 2 tasks that couldn't run: the scores say as much about the suite or the endpoint as about the model",
    );
  });

  test("with one repeat, the legend says mixed needs more", () => {
    const lines = formatScorecard({ suite: "jira", setup: "jira on", conditions: CONDITIONS, results: runs("a", "t", [true]) });
    expect(lines[1]).toBe("Skills: jira on · 1 task × 1 repeat · commit abc1234");
    expect(lines).toContain("Mixed     solved in some repeats only: capable but unstable (needs --repeat 2 or more)");
  });

  test("an app without a commit says so", () => {
    const lines = formatScorecard({ suite: "jira", setup: "jira on", conditions: { ...CONDITIONS, commit: "", clean: false }, results: runs("a", "t", [true]) });
    expect(lines[1]).toBe("Skills: jira on · 1 task × 1 repeat · no commit");
  });

  test("no results: nothing to score", () => {
    expect(formatScorecard({ suite: "jira", setup: "jira on", conditions: CONDITIONS, results: [] })).toEqual(["no tasks ran"]);
  });
});
