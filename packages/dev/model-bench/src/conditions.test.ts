import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectConditions, conditionsDiffer, type ConditionsDeps, type RunConditions } from "./conditions.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-bench-conditions-"));
  mkdirSync(join(dir, "nested"));
  writeFileSync(join(dir, "index.ts"), "export default {};");
  writeFileSync(join(dir, "nested", "tasks.ts"), "export const tasks = [];");
  writeFileSync(join(dir, "index.test.ts"), "test()");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const MODEL = {
  key: "qwen3.8",
  handle: {} as never,
  model: "qwen3.8:27b",
  settings: { think: true },
  provider: "ollama",
  endpoint: "http://ollama.example:11434",
  quantization: "Q4_K_M",
  capabilities: ["completion", "tools"],
};

/** Deps with a clean tree at `abc123` and the model above. */
const deps = (over: Partial<ConditionsDeps> = {}): ConditionsDeps => ({
  git: async (args) => (args[0] === "rev-parse" ? "abc123\n" : ""),
  model: MODEL,
  suite: "jira",
  ...over,
});

describe("collectConditions", () => {
  test("the commit, a clean tree, the model as its entry and its provider describe it, each skill's state and the data's hash", async () => {
    const conditions = await collectConditions({ jira: { body: "the skill body" }, confluence: "off" }, dir, deps());
    expect(conditions).toEqual({
      commit: "abc123",
      clean: true,
      suite: "jira",
      modelKey: "qwen3.8",
      model: "qwen3.8:27b",
      provider: "ollama",
      endpoint: "http://ollama.example:11434",
      settings: { think: true },
      quantization: "Q4_K_M",
      capabilities: ["completion", "tools"],
      skills: { jira: expect.stringMatching(/^[0-9a-f]{64}$/), confluence: "off" },
      data: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  test("the weights the model's server tells are recorded with it", async () => {
    const { model } = deps();
    expect((await collectConditions({}, dir, deps({ model: { ...model, weights: "org/m-fp8" } }))).weights).toBe("org/m-fp8");
    expect(Object.keys(await collectConditions({}, dir, deps()))).not.toContain("weights");
  });

  // run --json writes its file before the conditions are taken; in a folder git doesn't ignore, that
  // untracked file made every such run "not clean", and compare refused it.
  test("files git doesn't track don't count: only changes to tracked ones do", async () => {
    const asked: string[][] = [];
    await collectConditions({ jira: { body: "b" } }, dir, deps({ git: async (args) => (asked.push(args), args[0] === "rev-parse" ? "abc123\n" : "") }));
    expect(asked).toContainEqual(["status", "--porcelain", "--untracked-files=no"]);
  });

  test("a tree with changes isn't clean", async () => {
    const conditions = await collectConditions({ jira: { body: "b" } }, dir, deps({ git: async (args) => (args[0] === "rev-parse" ? "abc123\n" : " M src/x.ts\n") }));
    expect(conditions.clean).toBe(false);
  });

  // In an app its own plugins are part of the code that runs: one git doesn't know yet isn't in the commit.
  test("a file of the app's plugins git doesn't track isn't a clean tree", async () => {
    const asked: string[][] = [];
    const git = async (args: string[]) => (asked.push(args), args[0] === "rev-parse" ? "abc123\n" : args[0] === "ls-files" ? "plugins/orders/index.ts\n" : "");
    expect((await collectConditions({ jira: { body: "b" } }, dir, deps({ git }))).clean).toBe(false);
    expect(asked).toContainEqual(["ls-files", "--others", "--exclude-standard", "--", "plugins"]);
  });

  test("an app without git, or without a commit yet, has no commit and isn't clean", async () => {
    const git = async () => {
      throw new Error("not a git repository");
    };
    const conditions = await collectConditions({ jira: { body: "b" } }, dir, deps({ git }));
    expect([conditions.commit, conditions.clean]).toEqual(["", false]);
  });

  test("what's installed or built in a suite's package isn't its data", async () => {
    const before = (await collectConditions({ jira: { body: "b" } }, dir, deps())).data;
    for (const folder of ["node_modules/x", "dist", "nested/node_modules"]) {
      mkdirSync(join(dir, folder), { recursive: true });
      writeFileSync(join(dir, folder, "index.ts"), "x");
    }
    expect((await collectConditions({ jira: { body: "b" } }, dir, deps())).data).toBe(before);
  });

  test("another skill body is another skill hash, the same body the same", async () => {
    const of = (body: string) => collectConditions({ jira: { body } }, dir, deps());
    const [a, again, b] = await Promise.all([of("one"), of("one"), of("two")]);
    expect(a.skills.jira).toBe(again.skills.jira);
    expect(a.skills.jira).not.toBe(b.skills.jira);
  });

  test("a changed data file changes the data hash, a changed test doesn't", async () => {
    const before = (await collectConditions({ jira: { body: "b" } }, dir, deps())).data;
    writeFileSync(join(dir, "index.test.ts"), "test(); test();");
    expect((await collectConditions({ jira: { body: "b" } }, dir, deps())).data).toBe(before);
    writeFileSync(join(dir, "nested", "tasks.ts"), "export const tasks = [1];");
    expect((await collectConditions({ jira: { body: "b" } }, dir, deps())).data).not.toBe(before);
  });

  // A rename keeps every content but changes what the plugin loads: the hash must see paths, not only contents.
  test("a renamed data file changes the data hash", async () => {
    const before = (await collectConditions({ jira: { body: "b" } }, dir, deps())).data;
    rmSync(join(dir, "nested", "tasks.ts"));
    writeFileSync(join(dir, "nested", "other.ts"), "export const tasks = [];");
    expect((await collectConditions({ jira: { body: "b" } }, dir, deps())).data).not.toBe(before);
  });

  // #355: the model's settings move a score as much as the skill does, so a run records them.
  test("the model's settings, as its entry gives them", async () => {
    const model = { ...MODEL, settings: { think: false, temperature: 0.2, topK: 20 } };
    const conditions = await collectConditions({ jira: { body: "b" } }, dir, deps({ model }));
    expect(conditions.settings).toEqual({ think: false, temperature: 0.2, topK: 20 });
  });
});

describe("conditionsDiffer", () => {
  const base: RunConditions = { commit: "c1", clean: true, suite: "jira", modelKey: "k", model: "m", provider: "ollama", endpoint: "h", settings: { think: true }, quantization: "Q4_K_M", capabilities: [], skills: { jira: "s1" }, data: "d1" };

  test("two runs that differ only in the skill compare", () => {
    expect(conditionsDiffer(base, { ...base, skills: { jira: "off" } })).toEqual([]);
  });

  test("the model's key is a name only: two keys for the same model and settings compare", () => {
    expect(conditionsDiffer(base, { ...base, modelKey: "other" })).toEqual([]);
  });

  test("another suite is a difference", () => {
    expect(conditionsDiffer(base, { ...base, suite: "confluence" })).toEqual(["suite"]);
  });

  // One served name can stand for other weights from a run to the next.
  test("other weights behind the same name are a difference, and so are weights only one run knows", () => {
    const fp8 = { ...base, weights: "Qwen/Qwen3.8-27B-FP8" };
    expect(conditionsDiffer(fp8, { ...fp8 })).toEqual([]);
    expect(conditionsDiffer(fp8, { ...fp8, weights: "Qwen/Qwen3.8-27B" })).toEqual(["weights"]);
    expect(conditionsDiffer(base, fp8)).toEqual(["weights"]);
  });

  test("another quantization of the same model is a difference", () => {
    expect(conditionsDiffer(base, { ...base, quantization: "Q8_0" })).toEqual(["quantization"]);
  });

  test("every other difference is named", () => {
    expect(conditionsDiffer(base, { ...base, commit: "c2", model: "m2", data: "d2" })).toEqual(["commit", "model", "data"]);
  });

  // #456: the same model name on another server (vLLM instead of Ollama, another machine) isn't the same model.
  test("another provider or another endpoint is a difference", () => {
    expect(conditionsDiffer(base, { ...base, provider: "vllm" })).toEqual(["provider"]);
    expect(conditionsDiffer(base, { ...base, endpoint: "h2" })).toEqual(["endpoint"]);
  });

  // Regression (#456): runs recorded before providers have the Ollama's address as `host` and no provider; read as
  // an Ollama's endpoint, they still compare with a run on the same Ollama, instead of always differing.
  test("a run recorded before providers reads as one on Ollama, its host as the endpoint", () => {
    const { provider: _provider, endpoint: _endpoint, ...rest } = base;
    const older: RunConditions = { ...rest, host: "h" };
    expect(conditionsDiffer(older, base)).toEqual([]);
    expect(conditionsDiffer(older, { ...base, endpoint: "h2" })).toEqual(["endpoint"]);
    expect(conditionsDiffer(older, { ...base, provider: "vllm" })).toEqual(["provider"]);
  });

  // #355: two runs at different temperatures don't compare as if only the skill had changed.
  test("different model settings are a difference, the same ones in another order aren't", () => {
    expect(conditionsDiffer(base, { ...base, settings: { think: true, temperature: 0.2 } })).toEqual(["settings"]);
    expect(conditionsDiffer(base, { ...base, settings: { think: false } })).toEqual(["settings"]);
    const both = { think: true, temperature: 0.2, topK: 20 };
    expect(conditionsDiffer({ ...base, settings: both }, { ...base, settings: { topK: 20, temperature: 0.2, think: true } })).toEqual([]);
  });

  test("a run recorded before the settings were never compares with one that has them", () => {
    const { settings: _settings, ...older } = base;
    expect(conditionsDiffer(older, base)).toEqual(["settings"]);
    expect(conditionsDiffer(older, older)).toEqual(["settings"]);
  });

  // A dirty tree means the code that ran isn't the commit recorded: the two runs can't be shown to match.
  test("a run on a tree with changes never compares", () => {
    expect(conditionsDiffer(base, { ...base, clean: false })).toEqual(["clean"]);
    expect(conditionsDiffer({ ...base, clean: false }, { ...base, clean: false })).toEqual(["clean"]);
  });
});
