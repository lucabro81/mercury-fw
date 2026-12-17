import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_API_VERSION, type Plugin } from "@mercury-fw/plugin-types";
import type { RunConditions, SkillsRan } from "./conditions.ts";
import type { ModelEntry, RunModel } from "./models.ts";
import type { Suite, Task } from "./contract.ts";
import type { HarnessDeps } from "./harness.ts";
import { compareCommand, realDeps, runCommand, writeTaskFiles, type CommandDeps, type RunFile } from "./main.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-bench-main-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const task = (id: string, answerNeeded: string): Task => ({
  id,
  split: "train",
  taskType: "t",
  turns: ["go"],
  check: (_r, e) => e.answer(answerNeeded),
});

const suite: Suite = {
  compose: () => ({ plugins: [{ apiVersion: PLUGIN_API_VERSION, name: "jira", skills: [{ name: "jira", description: "d", body: "b" }] } as unknown as Plugin] }),
  fixtures: [],
  tasks: [task("a", "done"), task("b", "something else")],
};

const confluence: Suite = {
  compose: () => ({ plugins: [{ apiVersion: PLUGIN_API_VERSION, name: "confluence", skills: [{ name: "confluence", description: "d", body: "c" }] } as unknown as Plugin] }),
  fixtures: [],
  tasks: [task("c1", "done"), task("c2", "done")],
};

const CONDITIONS: RunConditions = { commit: "abc123", clean: true, suite: "jira", modelKey: "k", model: "m", provider: "ollama", endpoint: "h", settings: { think: true }, quantization: "q", capabilities: [], skills: { jira: "s" }, data: "d" };

const ENTRY: ModelEntry = { key: "q", handle: { name: "qwen3.8:27b" } as never, model: "qwen3.8:27b", settings: { think: true } };
const SHOWN = { provider: "ollama", endpoint: "http://ollama.example:11434", quantization: "Q4_K_M", capabilities: ["tools"] };

/** Deps answering every turn "done", calling `onOpen` first; the skills the conditions were taken for land in `bodies`, the models in `models`. */
function deps(onOpen: () => void = () => {}, { failOpen = false } = {}): { deps: CommandDeps; printed: string[]; bodies: Array<[SkillsRan, string]>; models: RunModel[] } {
  const printed: string[] = [];
  const bodies: Array<[SkillsRan, string]> = [];
  const models: RunModel[] = [];
  const harness: HarnessDeps = {
    open: async () => {
      onOpen();
      if (failOpen) throw new Error("model unreachable");
      return { send: async () => ({ steps: [{ content: [{ type: "text", text: "done" }] }], text: "done" }), close: async () => {} };
    },
    makeDir: async () => join(dir, "task"),
    removeDir: async () => {},
    writeFiles: async () => {},
    now: () => 0,
  };
  const conditions = async (skills: SkillsRan, name: string, model: RunModel) => {
    bodies.push([skills, name]);
    models.push(model);
    return CONDITIONS;
  };
  const loadModels = async () => ({ q: ENTRY, other: { ...ENTRY, key: "other" } });
  const showModel = async () => SHOWN;
  const suites: Record<string, Suite> = { jira: suite, confluence };
  const loadSuite = async (name: string) => suites[name]!;
  const now = () => new Date("2026-12-06T10:00:00Z");
  return { deps: { loadSuite, loadModels, showModel, harness, conditions, resultsDir: dir, now, print: (l) => void printed.push(l) }, printed, bodies, models };
}

type Written = { conditions: RunConditions | null; results: Array<{ id: string; hard: number; repeat: number }> };
const readFile = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Written;
const readJson = (path: string) => readFile(path).results;

describe("writeTaskFiles", () => {
  test("writes each file at its path in the task's folder, folders made as needed", async () => {
    await writeTaskFiles(dir, { "curated/jira-projects.md": "the shop: WEB", "curated/deep/note.md": "x" });
    expect(readFileSync(join(dir, "curated/jira-projects.md"), "utf8")).toBe("the shop: WEB");
    expect(readFileSync(join(dir, "curated/deep/note.md"), "utf8")).toBe("x");
  });
});

/** The file of the combination `name` in `out`. */
const combo = (out: string, name: string) => join(out, `${name}.json`);

describe("runCommand", () => {
  test("prints the scorecard and exits 0 when every task ran, failing checks included", async () => {
    const { deps: d, printed } = deps();
    expect(await runCommand({ suites: ["jira"], models: ["q"], out: join(dir, "out") }, d)).toBe(0);
    expect(printed).toContain(["Total".padEnd(5), "2".padStart(5), "50% [0–100]".padEnd(14), "1".padStart(8), "0".padStart(5), "1".padStart(8), "50%".padStart(4), "0s".padStart(9)].join("  "));
  });

  test("exits 1 when a task couldn't run", async () => {
    const { deps: d } = deps(() => {}, { failOpen: true });
    expect(await runCommand({ suites: ["jira"], models: ["q"], ids: ["a"], out: join(dir, "out") }, d)).toBe(1);
  });

  test("writes the combination's results to its file in --out, filled as each task ends", async () => {
    const out = join(dir, "out");
    const seen: string[][] = [];
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps(() => void seen.push(readJson(combo(out, "jira__q__jira-on")).map((r) => r.id))).deps);
    expect(readJson(combo(out, "jira__q__jira-on")).map((r) => [r.id, r.hard])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
    expect(seen).toEqual([[], ["a"]]);
  });

  test("writes the per-task detail and the scorecard next to it, as a .txt", async () => {
    const out = join(dir, "out");
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps);
    const text = readFileSync(join(out, "jira__q__jira-on.txt"), "utf8");
    expect(text).toContain("a (train, t): passed, 1/1 checks");
    expect(text).toContain("Suite jira · k = m (q, think on, default sampling)");
  });

  // results/ is ignored by git, so on a fresh clone it isn't there.
  test("the --out folder is made when it's missing", async () => {
    const out = join(dir, "results", "nested");
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps);
    expect(readJson(combo(out, "jira__q__jira-on")).map((r) => r.id)).toEqual(["a", "b"]);
  });

  test("an --out that can't be written stops the run before any task", async () => {
    let opened = false;
    const out = join(dir, "is-a-file");
    writeFileSync(out, "x");
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, deps(() => void (opened = true)).deps)).rejects.toThrow();
    expect(opened).toBe(false);
  });

  test("without --out, a new folder under results/ named after the suites and the time", async () => {
    await runCommand({ suites: ["jira"], models: ["q"] }, deps().deps);
    expect(existsSync(combo(join(dir, "jira-20261206-100000"), "jira__q__jira-on"))).toBe(true);
  });

  test("reads a candidate skill from its file", async () => {
    const skill = join(dir, "candidate.md");
    writeFileSync(skill, "candidate body");
    let body: string | undefined;
    const { deps: d } = deps();
    const open = d.harness.open;
    d.harness.open = async (composition, dir, model) => {
      body = composition.plugins[0]?.skills?.[0]?.body;
      return open(composition, dir, model);
    };
    await runCommand({ suites: ["jira"], models: ["q"], setups: [`jira=${skill}`], ids: ["a"], out: join(dir, "out") }, d);
    expect(body).toBe("candidate body");
  });

  test("the file holds the run's conditions, taken for the skill body that runs", async () => {
    const own = deps();
    await runCommand({ suites: ["jira"], models: ["q"], out: join(dir, "own") }, own.deps);
    expect(readFile(combo(join(dir, "own"), "jira__q__jira-on")).conditions).toEqual(CONDITIONS);
    expect(own.bodies).toEqual([[{ jira: { body: "b" } }, "jira"]]);
    const skill = join(dir, "candidate.md");
    writeFileSync(skill, "---\nname: jira\ndescription: d\n---\ncandidate body");
    const candidate = deps();
    await runCommand({ suites: ["jira"], models: ["q"], setups: [`jira=${skill}`], out: join(dir, "cand") }, candidate.deps);
    expect(candidate.bodies).toEqual([[{ jira: { body: "candidate body" } }, "jira"]]);
  });

  test("a setup turning the skill off: the conversation gets the plugin without it, the conditions say off", async () => {
    let skills: string[] | undefined;
    const d = deps();
    const open = d.deps.harness.open;
    d.deps.harness.open = async (composition, dir, model) => {
      skills = composition.plugins.flatMap((p) => (p.skills ?? []).map((s) => s.name));
      return open(composition, dir, model);
    };
    await runCommand({ suites: ["jira"], models: ["q"], setups: ["jira=off"], ids: ["a"], out: join(dir, "out") }, d.deps);
    expect(skills).toEqual([]);
    expect(d.bodies).toEqual([[{ jira: "off" }, "jira"]]);
  });

  test("a setup naming a candidate's file runs its body", async () => {
    const skill = join(dir, "candidate.md");
    writeFileSync(skill, "candidate body");
    const d = deps();
    await runCommand({ suites: ["jira"], models: ["q"], setups: [`jira=${skill}`], ids: ["a"], out: join(dir, "out") }, d.deps);
    expect(d.bodies).toEqual([[{ jira: { body: "candidate body" } }, "jira"]]);
  });

  test("a setup naming a skill the suite doesn't have stops the run before any task", async () => {
    let opened = false;
    await expect(runCommand({ suites: ["jira"], models: ["q"], setups: ["bitbucket=off"], out: join(dir, "out") }, deps(() => void (opened = true)).deps)).rejects.toThrow('the setup names "bitbucket"');
    expect(opened).toBe(false);
  });

  test("the conversations run on the model named, the conditions get it with what Ollama says of it", async () => {
    const opened: ModelEntry[] = [];
    const d = deps();
    const open = d.deps.harness.open;
    d.deps.harness.open = async (composition, dir, model) => {
      opened.push(model);
      return open(composition, dir, model);
    };
    await runCommand({ suites: ["jira"], models: ["q"], ids: ["a"], out: join(dir, "out") }, d.deps);
    expect(opened).toEqual([ENTRY]);
    expect(d.models).toEqual([{ ...ENTRY, ...SHOWN }]);
  });

  test("a model Ollama can't describe stops the run before any task", async () => {
    let opened = false;
    const d = deps(() => void (opened = true));
    d.deps.showModel = async () => {
      throw new Error("q: http://ollama.example:11434 didn't answer: connection refused");
    };
    await expect(runCommand({ suites: ["jira"], models: ["q"], out: join(dir, "out") }, d.deps)).rejects.toThrow("didn't answer");
    expect(opened).toBe(false);
  });

  test("every combination's conditions are taken before any task runs", async () => {
    const order: string[] = [];
    const { deps: d } = deps(() => void order.push("task"));
    const conditions = d.conditions;
    d.conditions = async (skills, name, model) => {
      order.push("conditions");
      return conditions(skills, name, model);
    };
    await runCommand({ suites: ["jira"], models: ["q", "other"], ids: ["a"], out: join(dir, "out") }, d);
    expect(order).toEqual(["conditions", "conditions", "task", "task"]);
  });

  test("--repeat runs every task that many times, each result with its repeat, the file filled as they end", async () => {
    const out = join(dir, "out");
    const path = combo(out, "jira__q__jira-on");
    const seen: number[] = [];
    await runCommand({ suites: ["jira"], models: ["q"], out, repeat: 3 }, deps(() => void seen.push(readJson(path).length)).deps);
    expect(readJson(path).map((r) => [r.id, r.repeat, r.hard])).toEqual([
      ["a", 1, 1],
      ["b", 1, 0],
      ["a", 2, 1],
      ["b", 2, 0],
      ["a", 3, 1],
      ["b", 3, 0],
    ]);
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test("without --repeat every result is repeat 1", async () => {
    const out = join(dir, "out");
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps);
    expect(readJson(combo(out, "jira__q__jira-on")).map((r) => r.repeat)).toEqual([1, 1]);
  });
});

/** A finished result of `id` in repeat 1, as a combination's file keeps it. */
const kept = (id: string, over: Record<string, unknown> = {}) => ({ id, split: "train", taskType: "t", hard: 1, soft: 1, checks: [], turns: [], misses: [], seconds: 1, repeat: 1, ...over });

describe("runCommand, the matrix", () => {
  /** Deps recording each conversation as [suite's plugin, model key, skills]. */
  function recording() {
    const d = deps();
    const opened: Array<[string, string, string[]]> = [];
    const open = d.deps.harness.open;
    d.deps.harness.open = async (composition, dir, model) => {
      opened.push([composition.plugins[0]!.name, model.key, composition.plugins.flatMap((p) => (p.skills ?? []).map((s) => s.name))]);
      return open(composition, dir, model);
    };
    return { ...d, opened };
  }

  test("one suite, two models, two setups: four combinations, model then setup, a file each", async () => {
    const out = join(dir, "out");
    const r = recording();
    await runCommand({ suites: ["jira"], models: ["q", "other"], setups: ["jira=on", "jira=off"], ids: ["a"], out }, r.deps);
    expect(r.opened).toEqual([
      ["jira", "q", ["jira"]],
      ["jira", "q", []],
      ["jira", "other", ["jira"]],
      ["jira", "other", []],
    ]);
    for (const name of ["jira__q__jira-on", "jira__q__jira-off", "jira__other__jira-on", "jira__other__jira-off"]) {
      expect(existsSync(combo(out, name))).toBe(true);
      expect(existsSync(join(out, `${name}.txt`))).toBe(true);
    }
  });

  test("two suites, two models: suite then model, each suite with all its skills on", async () => {
    const r = recording();
    await runCommand({ suites: ["jira", "confluence"], models: ["q", "other"], out: join(dir, "out") }, r.deps);
    expect(r.opened.filter((_, i) => i % 2 === 0)).toEqual([
      ["jira", "q", ["jira"]],
      ["jira", "other", ["jira"]],
      ["confluence", "q", ["confluence"]],
      ["confluence", "other", ["confluence"]],
    ]);
  });

  test("with several suites, --setup, --split and --task are refused", async () => {
    for (const extra of [{ setups: ["jira=off"] }, { split: "test" as const }, { ids: ["a"] }]) {
      await expect(runCommand({ suites: ["jira", "confluence"], models: ["q"], ...extra }, deps().deps)).rejects.toThrow("--setup, --split and --task go with one suite");
    }
  });

  test("says how much it will run and roughly how long before starting, then where it is after each task", async () => {
    const { deps: d, printed } = deps();
    await runCommand({ suites: ["jira"], models: ["q", "other"], setups: ["jira=on", "jira=off"], out: join(dir, "out") }, d);
    expect(printed[0]).toBe("4 combinations, 8 task runs: about 5m at 40s a task");
    expect(printed).toContain("[1/8] jira · q · jira on · a #1 passed · under a minute left");
    expect(printed).toContain("[8/8] jira · other · jira off · b #1 FAILED · done");
  });

  test("a summary table, a row per combination, when there's more than one", async () => {
    const { deps: d, printed } = deps();
    await runCommand({ suites: ["jira"], models: ["q", "other"], out: join(dir, "out") }, d);
    const header = printed.findIndex((l) => l.startsWith("Suite  Model"));
    expect(header).toBeGreaterThan(-1);
    expect(printed.slice(header + 1, header + 3).map((l) => l.split(/\s{2,}/).slice(0, 3))).toEqual([
      ["jira", "q", "jira on"],
      ["jira", "other", "jira on"],
    ]);
  });

  test("a rerun on the same --out skips a finished combination", async () => {
    const out = join(dir, "out");
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps);
    let opened = 0;
    const again = deps(() => void opened++);
    expect(await runCommand({ suites: ["jira"], models: ["q"], out }, again.deps)).toBe(0);
    expect(opened).toBe(0);
    expect(again.printed.some((l) => l.startsWith("Total"))).toBe(true);
  });

  test("a rerun on the same --out runs only what a cut-short combination is missing", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: CONDITIONS, results: [kept("a")] }));
    let opened = 0;
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps(() => void opened++).deps);
    expect(opened).toBe(1);
    expect(readJson(combo(out, "jira__q__jira-on")).map((r) => [r.id, r.repeat])).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
  });

  // A resume took a result with an error as done: a run cut short by an endpoint
  // that went down could never be finished, its tasks failed for good.
  test("a rerun runs again the tasks that couldn't run: they aren't a score", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: CONDITIONS, results: [kept("a", { hard: 0, soft: 0, error: "model unreachable" }), kept("b")] }));
    let opened = 0;
    expect(await runCommand({ suites: ["jira"], models: ["q"], out }, deps(() => void opened++).deps)).toBe(0);
    expect(opened).toBe(1);
    expect(readJson(combo(out, "jira__q__jira-on")).map((r) => [r.id, r.repeat, "error" in r])).toEqual([
      ["b", 1, false],
      ["a", 1, false],
    ]);
  });

  // A dirty tree's commit isn't the code that ran, so a resume can't tell it runs the same code;
  // the refusal used to name "clean" as the condition that differed, though nothing did.
  test("a file made on a tree with changes can't be resumed, and says why", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    const dirty = { ...CONDITIONS, clean: false };
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: dirty, results: [kept("a")] }));
    const d = deps();
    d.deps.conditions = async () => dirty;
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, d.deps)).rejects.toThrow(
      `${combo(out, "jira__q__jira-on")} was made on a tree with uncommitted changes, so it can't be resumed: commit, then run on another --out`,
    );
  });

  test("a file an older bench wrote is refused by name, not read halfway", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    const { misses: _, ...older } = kept("a");
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: CONDITIONS, results: [{ ...older, unmatched: [] }] }));
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps)).rejects.toThrow(`${combo(out, "jira__q__jira-on")} isn't the results of a bench run, or an older bench wrote it`);
  });

  test("a file made without a commit can't be resumed, and says why", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    const none = { ...CONDITIONS, commit: "", clean: false };
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: none, results: [kept("a")] }));
    const d = deps();
    d.deps.conditions = async () => none;
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, d.deps)).rejects.toThrow("can't be resumed without a commit to say which code ran");
  });

  test("a file with results this run doesn't ask for is refused: its scorecard would mix them in", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: CONDITIONS, results: [kept("a"), kept("a", { repeat: 2 }), kept("z")] }));
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps)).rejects.toThrow(
      `${combo(out, "jira__q__jira-on")} has results this run doesn't ask for (a #2, z #1): use another --out, or the same --task, --split and --repeat`,
    );
  });

  test("a suite with no task to run is refused before any task", async () => {
    await expect(runCommand({ suites: ["jira"], models: ["q"], split: "test", out: join(dir, "out") }, deps().deps)).rejects.toThrow("the jira suite has no task to run in the test split");
  });

  test("a suite named twice is refused", async () => {
    await expect(runCommand({ suites: ["jira", "jira"], models: ["q"], out: join(dir, "out") }, deps().deps)).rejects.toThrow('the suite "jira" is named twice');
  });

  test("two combinations that would write to the same file are refused before any task", async () => {
    const d = deps();
    d.deps.loadModels = async () => ({ "a/b": { ...ENTRY, key: "a/b" }, "a-b": { ...ENTRY, key: "a-b" } });
    await expect(runCommand({ suites: ["jira"], models: ["a/b", "a-b"], out: join(dir, "out") }, d.deps)).rejects.toThrow(
      "two combinations would write to the same file, jira__a-b__jira-on: give the models keys that differ in letters or digits",
    );
  });

  test("a file cut short before its conditions were taken starts over", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: null, results: [{ id: "stale" }] }));
    let opened = 0;
    await runCommand({ suites: ["jira"], models: ["q"], out }, deps(() => void opened++).deps);
    expect(opened).toBe(2);
    expect(readJson(combo(out, "jira__q__jira-on")).map((r) => r.id)).toEqual(["a", "b"]);
  });

  test("a file made under other conditions stops the run before any task, naming it", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ conditions: { ...CONDITIONS, commit: "older" }, results: [] }));
    let opened = false;
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, deps(() => void (opened = true)).deps)).rejects.toThrow(
      `${combo(out, "jira__q__jira-on")} was made under other conditions (commit): use another --out, or remove it`,
    );
    expect(opened).toBe(false);
  });

  test("a file that isn't a run's stops the run, naming it", async () => {
    const out = join(dir, "out");
    mkdirSync(out);
    writeFileSync(combo(out, "jira__q__jira-on"), JSON.stringify({ hello: 1 }));
    await expect(runCommand({ suites: ["jira"], models: ["q"], out }, deps().deps)).rejects.toThrow(`${combo(out, "jira__q__jira-on")} isn't the results of a bench run`);
  });

  test("--skillopt-out with more than one combination is refused", async () => {
    await expect(runCommand({ suites: ["jira"], models: ["q", "other"], skilloptOut: join(dir, "r") }, deps().deps)).rejects.toThrow("--skillopt-out takes one combination");
  });

  test("exits 1 when a task of any combination couldn't run", async () => {
    const d = deps();
    const open = d.deps.harness.open;
    d.deps.harness.open = async (composition, dir, model) => {
      if (model.key === "other") throw new Error("model unreachable");
      return open(composition, dir, model);
    };
    expect(await runCommand({ suites: ["jira"], models: ["q", "other"], out: join(dir, "out") }, d.deps)).toBe(1);
  });
});

describe("runCommand --skillopt-out", () => {
  test("writes what SkillOpt reads of the run into the folder: a conversation per task, and the results", async () => {
    const out = join(dir, "rollout");
    await runCommand({ suites: ["jira"], models: ["q"], skilloptOut: out }, deps().deps);
    const results = JSON.parse(readFileSync(join(out, "results.json"), "utf8")) as Array<{ id: string; hard: number }>;
    expect(results.map((r) => [r.id, r.hard])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
    expect(existsSync(join(out, "predictions", "a", "conversation.json"))).toBe(true);
    expect(existsSync(join(out, "predictions", "b", "conversation.json"))).toBe(true);
  });

  // Every SkillOpt rollout is a run: a results folder for each would fill results/ with hundreds.
  test("writes no --out folder of its own", async () => {
    await runCommand({ suites: ["jira"], models: ["q"], skilloptOut: join(dir, "rollout") }, deps().deps);
    expect(existsSync(join(dir, "jira-20261206-100000"))).toBe(false);
  });
});

describe("compareCommand", () => {
  /** A run file of two tasks, `pass` saying which passed. */
  const file = (name: string, skill: string, pass: [boolean, boolean]) => {
    const path = join(dir, name);
    const results = (["count-1", "count-2"] as const).map((id, i) => ({ id, split: "test" as const, taskType: "count", hard: pass[i] ? (1 as const) : (0 as const), soft: 0, checks: [], turns: [], misses: [], seconds: 1, repeat: 1 }));
    writeFileSync(path, JSON.stringify({ conditions: { ...CONDITIONS, skills: { jira: skill } }, results } satisfies RunFile));
    return path;
  };

  test("prints the comparison of the two files and exits 0, whatever the verdict", async () => {
    const { deps: d, printed } = deps();
    expect(await compareCommand({ a: file("b.json", "s1", [true, false]), b: file("c.json", "s2", [true, true]) }, d)).toBe(0);
    expect(printed[1]).toBe("2 tasks in common, 1 repeat a task in A, 1 in B");
    expect(printed).toContainEqual(expect.stringMatching(/^On the jira suite, on the same model: A and B can.t be told apart, B \+50\.0 points/));
  });

  test("a file that isn't a run's results is refused, naming it", async () => {
    const path = join(dir, "notes.json");
    writeFileSync(path, JSON.stringify([{ id: "a" }]));
    await expect(compareCommand({ a: path, b: file("c.json", "s2", [true, true]) }, deps().deps)).rejects.toThrow(`${path} isn't the results of a bench run`);
  });
});

// The process runs with a throwaway home, and git with it took no notice of the files the person
// ignores everywhere: one of those under plugins/ made every run "not clean", so never comparable.
describe("realDeps", () => {
  test("git runs with the person's own home: a file they ignore everywhere isn't an uncommitted change", async () => {
    const [app, home] = [join(dir, "app"), join(dir, "home")];
    mkdirSync(join(app, "plugins/orders"), { recursive: true });
    mkdirSync(join(app, "bench/orders"), { recursive: true });
    mkdirSync(home);
    writeFileSync(join(app, "bench/orders/index.ts"), "export default {};");
    const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: app });
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "app");
    writeFileSync(join(app, "plugins/orders/notes.swp"), "x");
    writeFileSync(join(home, ".gitconfig"), `[core]\n\texcludesFile = ${join(home, "ignored")}\n`);
    writeFileSync(join(home, "ignored"), "*.swp\n");
    const clean = async (real: string | undefined) => (await realDeps(app, real).conditions({}, "orders", { ...ENTRY, ...SHOWN })).clean;
    expect(await clean(home)).toBe(true);
    writeFileSync(join(app, "plugins/orders/index.ts"), "x");
    expect(await clean(home)).toBe(false);
  });
});
