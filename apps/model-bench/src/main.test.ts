import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_API_VERSION, type Plugin } from "@mercury-fw/plugin-types";
import type { RunConditions, SkillsRan } from "./conditions.ts";
import type { ModelEntry, RunModel } from "./models.ts";
import type { Suite, Task } from "./contract.ts";
import type { HarnessDeps } from "./harness.ts";
import { compareCommand, runCommand, seedVaultFiles, type CommandDeps, type RunFile } from "./main.ts";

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
  plugins: () => [{ apiVersion: PLUGIN_API_VERSION, name: "jira", skills: [{ name: "jira", description: "d", body: "b" }] } as unknown as Plugin],
  fixtures: [],
  tasks: [task("a", "done"), task("b", "something else")],
};

const CONDITIONS: RunConditions = { commit: "abc123", clean: true, modelKey: "k", model: "m", host: "h", settings: { think: true }, quantization: "q", capabilities: [], skills: { jira: "s" }, data: "d" };

const ENTRY: ModelEntry = { key: "q", model: "qwen3.8:27b", host: "http://ollama.example:11434", settings: { think: true } };
const SHOWN = { quantization: "Q4_K_M", capabilities: ["tools"] };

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
    makeVault: async () => join(dir, "vault"),
    removeVault: async () => {},
    seedVault: async () => {},
    now: () => 0,
  };
  const conditions = async (skills: SkillsRan, name: string, model: RunModel) => {
    bodies.push([skills, name]);
    models.push(model);
    return CONDITIONS;
  };
  const loadModels = async () => ({ q: ENTRY, other: { ...ENTRY, key: "other" } });
  const showModel = async () => SHOWN;
  return { deps: { loadSuite: async () => suite, loadModels, showModel, harness, conditions, print: (l) => void printed.push(l) }, printed, bodies, models };
}

type Written = { conditions: RunConditions | null; results: Array<{ id: string; hard: number; repeat: number }> };
const readFile = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Written;
const readJson = (path: string) => readFile(path).results;

describe("seedVaultFiles", () => {
  test("writes each note at its path in the vault, folders made as needed", async () => {
    await seedVaultFiles(dir, { "curated/jira-projects.md": "the shop: WEB", "curated/deep/note.md": "x" });
    expect(readFileSync(join(dir, "curated/jira-projects.md"), "utf8")).toBe("the shop: WEB");
    expect(readFileSync(join(dir, "curated/deep/note.md"), "utf8")).toBe("x");
  });
});

describe("runCommand", () => {
  test("prints the report and exits 0 when every task ran, failing checks included", async () => {
    const { deps: d, printed } = deps();
    expect(await runCommand({ suite: "jira", models: ["q"] }, d)).toBe(0);
    expect(printed).toContain(["Total".padEnd(5), "2".padStart(5), "50% [0–100]".padEnd(14), "1".padStart(8), "0".padStart(5), "1".padStart(8), "50%".padStart(4), "0s".padStart(9)].join("  "));
  });

  test("exits 1 when a task couldn't run", async () => {
    const { deps: d } = deps(() => {}, { failOpen: true });
    expect(await runCommand({ suite: "jira", models: ["q"], ids: ["a"] }, d)).toBe(1);
  });

  test("writes the results to the JSON file", async () => {
    const path = join(dir, "results.json");
    await runCommand({ suite: "jira", models: ["q"], json: path }, deps().deps);
    expect(readJson(path).map((r) => [r.id, r.hard])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
  });

  test("empties the JSON file before any task runs, and fills it as each task ends", async () => {
    const path = join(dir, "results.json");
    writeFileSync(path, JSON.stringify({ conditions: null, results: [{ id: "stale", hard: 1 }] }));
    const seen: string[][] = [];
    await runCommand({ suite: "jira", models: ["q"], json: path }, deps(() => void seen.push(readJson(path).map((r) => r.id))).deps);
    expect(seen).toEqual([[], ["a"]]);
  });

  // The README's results/ is ignored by git, so on a fresh clone it isn't there.
  test("the JSON file's folder is made when it's missing", async () => {
    const path = join(dir, "results", "nested", "baseline.json");
    await runCommand({ suite: "jira", models: ["q"], json: path }, deps().deps);
    expect(readJson(path).map((r) => r.id)).toEqual(["a", "b"]);
  });

  test("a JSON file it can't write stops the run before any task", async () => {
    let opened = false;
    const path = join(dir, "is-a-folder");
    mkdirSync(path);
    await expect(runCommand({ suite: "jira", models: ["q"], json: path }, deps(() => void (opened = true)).deps)).rejects.toThrow();
    expect(opened).toBe(false);
  });

  test("a run that fails to start leaves no stale results in the JSON file", async () => {
    const path = join(dir, "results.json");
    writeFileSync(path, JSON.stringify({ conditions: null, results: [{ id: "stale", hard: 1 }] }));
    const { deps: d } = deps();
    d.loadSuite = async () => {
      throw new Error('no suite "jira"');
    };
    await expect(runCommand({ suite: "jira", models: ["q"], json: path }, d)).rejects.toThrow('no suite "jira"');
    expect(existsSync(path) ? readJson(path) : []).toEqual([]);
  });

  test("reads a candidate skill from its file", async () => {
    const skill = join(dir, "candidate.md");
    writeFileSync(skill, "candidate body");
    let body: string | undefined;
    const { deps: d } = deps();
    const open = d.harness.open;
    d.harness.open = async (plugins, vault, model) => {
      body = plugins[0]?.skills?.[0]?.body;
      return open(plugins, vault, model);
    };
    await runCommand({ suite: "jira", models: ["q"], skill, ids: ["a"] }, d);
    expect(body).toBe("candidate body");
  });

  test("the JSON file holds the run's conditions, taken for the skill body that runs", async () => {
    const path = join(dir, "results.json");
    const own = deps();
    await runCommand({ suite: "jira", models: ["q"], json: path }, own.deps);
    expect(readFile(path).conditions).toEqual(CONDITIONS);
    expect(own.bodies).toEqual([[{ jira: { body: "b" } }, "jira"]]);
    const skill = join(dir, "candidate.md");
    writeFileSync(skill, "---\nname: jira\ndescription: d\n---\ncandidate body");
    const candidate = deps();
    await runCommand({ suite: "jira", models: ["q"], skill, json: path }, candidate.deps);
    expect(candidate.bodies).toEqual([[{ jira: { body: "candidate body" } }, "jira"]]);
  });

  test("a setup turning the skill off: the conversation gets the plugin without it, the conditions say off", async () => {
    let skills: string[] | undefined;
    const d = deps();
    const open = d.deps.harness.open;
    d.deps.harness.open = async (plugins, vault, model) => {
      skills = plugins.flatMap((p) => (p.skills ?? []).map((s) => s.name));
      return open(plugins, vault, model);
    };
    await runCommand({ suite: "jira", models: ["q"], setups: ["jira=off"], ids: ["a"] }, d.deps);
    expect(skills).toEqual([]);
    expect(d.bodies).toEqual([[{ jira: "off" }, "jira"]]);
  });

  test("a setup naming a candidate's file runs its body", async () => {
    const skill = join(dir, "candidate.md");
    writeFileSync(skill, "candidate body");
    const d = deps();
    await runCommand({ suite: "jira", models: ["q"], setups: [`jira=${skill}`], ids: ["a"] }, d.deps);
    expect(d.bodies).toEqual([[{ jira: { body: "candidate body" } }, "jira"]]);
  });

  test("a setup naming a skill the suite doesn't have stops the run before any task", async () => {
    let opened = false;
    await expect(runCommand({ suite: "jira", models: ["q"], setups: ["bitbucket=off"] }, deps(() => void (opened = true)).deps)).rejects.toThrow('the setup names "bitbucket"');
    expect(opened).toBe(false);
  });

  test("the conversations run on the model named, the conditions get it with what Ollama says of it", async () => {
    const opened: ModelEntry[] = [];
    const d = deps();
    const open = d.deps.harness.open;
    d.deps.harness.open = async (plugins, vault, model) => {
      opened.push(model);
      return open(plugins, vault, model);
    };
    await runCommand({ suite: "jira", models: ["q"], ids: ["a"] }, d.deps);
    expect(opened).toEqual([ENTRY]);
    expect(d.models).toEqual([{ ...ENTRY, ...SHOWN }]);
  });

  test("a model Ollama can't describe stops the run before any task", async () => {
    let opened = false;
    const d = deps(() => void (opened = true));
    d.deps.showModel = async () => {
      throw new Error("q: http://ollama.example:11434 didn't answer: connection refused");
    };
    await expect(runCommand({ suite: "jira", models: ["q"] }, d.deps)).rejects.toThrow("didn't answer");
    expect(opened).toBe(false);
  });

  test("more than one model is refused: a run is one combination", async () => {
    await expect(runCommand({ suite: "jira", models: ["q", "other"] }, deps().deps)).rejects.toThrow("one model at a time");
  });

  test("more than one setup is refused: a run is one combination", async () => {
    await expect(runCommand({ suite: "jira", models: ["q"], setups: ["jira=on", "jira=off"] }, deps().deps)).rejects.toThrow("one --setup at a time");
  });

  test("--setup and --skill together are refused", async () => {
    await expect(runCommand({ suite: "jira", models: ["q"], setups: ["jira=off"], skill: "x.md" }, deps().deps)).rejects.toThrow("--skill and --setup don't go together");
  });

  test("the conditions are taken before any task runs", async () => {
    const order: string[] = [];
    const { deps: d } = deps(() => void order.push("task"));
    const conditions = d.conditions;
    d.conditions = async (skills, name, model) => {
      order.push("conditions");
      return conditions(skills, name, model);
    };
    await runCommand({ suite: "jira", models: ["q"], ids: ["a"] }, d);
    expect(order).toEqual(["conditions", "task"]);
  });

  test("--repeat runs every task that many times, each result with its repeat, the file filled as they end", async () => {
    const path = join(dir, "results.json");
    const seen: number[] = [];
    await runCommand({ suite: "jira", models: ["q"], json: path, repeat: 3 }, deps(() => void seen.push(readJson(path).length)).deps);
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
    const path = join(dir, "results.json");
    await runCommand({ suite: "jira", models: ["q"], json: path }, deps().deps);
    expect(readJson(path).map((r) => r.repeat)).toEqual([1, 1]);
  });
});

describe("runCommand --skillopt-out", () => {
  test("writes what SkillOpt reads of the run into the folder: a conversation per task, and the results", async () => {
    const out = join(dir, "rollout");
    await runCommand({ suite: "jira", models: ["q"], skilloptOut: out }, deps().deps);
    const results = JSON.parse(readFileSync(join(out, "results.json"), "utf8")) as Array<{ id: string; hard: number }>;
    expect(results.map((r) => [r.id, r.hard])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
    expect(existsSync(join(out, "predictions", "a", "conversation.json"))).toBe(true);
    expect(existsSync(join(out, "predictions", "b", "conversation.json"))).toBe(true);
  });
});

describe("compareCommand", () => {
  /** A run file of two tasks, `pass` saying which passed. */
  const file = (name: string, skill: string, pass: [boolean, boolean]) => {
    const path = join(dir, name);
    const results = (["count-1", "count-2"] as const).map((id, i) => ({ id, split: "test" as const, taskType: "count", hard: pass[i] ? (1 as const) : (0 as const), soft: 0, checks: [], turns: [], unmatched: [], seconds: 1, repeat: 1 }));
    writeFileSync(path, JSON.stringify({ conditions: { ...CONDITIONS, skills: { jira: skill } }, results } satisfies RunFile));
    return path;
  };

  test("prints the comparison of the two files and exits 0, whatever the verdict", async () => {
    const { deps: d, printed } = deps();
    expect(await compareCommand({ baseline: file("b.json", "s1", [true, false]), candidate: file("c.json", "s2", [true, true]) }, d)).toBe(0);
    expect(printed[0]).toBe("2 tasks in common, 1 repeat a task in the baseline, 1 in the candidate");
    expect(printed[1]).toStartWith("not distinguishable: mean +50.0 points");
  });

  test("a file that isn't a run's results is refused, naming it", async () => {
    const path = join(dir, "notes.json");
    writeFileSync(path, JSON.stringify([{ id: "a" }]));
    await expect(compareCommand({ baseline: path, candidate: file("c.json", "s2", [true, true]) }, deps().deps)).rejects.toThrow(`${path} isn't the results of a model-bench run`);
  });
});
