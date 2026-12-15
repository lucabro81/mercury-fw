import { describe, expect, test } from "bun:test";
import type { RunResult } from "./main.ts";
import { comboName, formatDuration, formatSummary, missingPairs, setupSlug } from "./matrix.ts";

const result = (id: string, repeat: number, hard: 0 | 1 = 1): RunResult => ({ id, split: "test", taskType: "t", hard, soft: hard, checks: [], turns: [], unmatched: [], seconds: 10, repeat });

describe("setupSlug and comboName", () => {
  test("a setup as a file name: each skill with its state, a candidate by its hash's start", () => {
    expect(setupSlug({ confluence: "on", jira: "off" }, { confluence: "c", jira: "off" })).toBe("confluence-on_jira-off");
    expect(setupSlug({ jira: { candidate: "x" } }, { jira: "0123456789abcdef" })).toBe("jira-candidate-01234567");
  });

  test("a combination's file name: suite, model key, setup, anything unsafe in a file name made a dash", () => {
    expect(comboName("jira", "qwen3.8", "jira-on")).toBe("jira__qwen3.8__jira-on");
    expect(comboName("jira", "qwen3.8:27b/q4", "jira-on")).toBe("jira__qwen3.8-27b-q4__jira-on");
  });
});

describe("missingPairs", () => {
  test("nothing kept: every task in every repeat, repeat by repeat", () => {
    expect(missingPairs(["a", "b"], 2, [])).toEqual([
      { repeat: 1, ids: ["a", "b"] },
      { repeat: 2, ids: ["a", "b"] },
    ]);
  });

  test("the pairs a cut-short run already has are left out, a repeat with nothing left dropped", () => {
    expect(missingPairs(["a", "b"], 3, [result("a", 1), result("b", 1), result("a", 2)])).toEqual([
      { repeat: 2, ids: ["b"] },
      { repeat: 3, ids: ["a", "b"] },
    ]);
  });

  test("a finished combination has nothing missing", () => {
    expect(missingPairs(["a"], 1, [result("a", 1, 0)])).toEqual([]);
  });
});

describe("formatDuration", () => {
  test("hours and minutes, minutes alone, or under a minute", () => {
    expect(formatDuration(95_040)).toBe("26h 24m");
    expect(formatDuration(320)).toBe("5m");
    expect(formatDuration(3600)).toBe("1h 0m");
    expect(formatDuration(59)).toBe("under a minute");
  });
});

describe("formatSummary", () => {
  test("one row per combination, in the order given, columns as wide as their longest cell", () => {
    const rows = [
      { suite: "jira", model: "qwen3.8", setup: "jira on", results: [result("a", 1), result("a", 2), result("b", 1, 0), result("b", 2, 0)] },
      { suite: "jira", model: "gemma4", setup: "jira off", results: [result("a", 1), result("a", 2, 0), result("b", 1, 0), result("b", 2, 0)] },
    ];
    const line = (cells: string[]) => cells.join("  ");
    expect(formatSummary(rows)).toEqual([
      line(["Suite", "Model  ", "Setup   ", "Success", "Always ✓", "Mixed", "Always ✗", "Time/task"]),
      line(["jira ", "qwen3.8", "jira on ", "    50%", "       1", "    0", "       1", "      10s"]),
      line(["jira ", "gemma4 ", "jira off", "    25%", "       0", "    1", "       1", "      10s"]),
    ]);
  });
});
