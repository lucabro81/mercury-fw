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

/** Deps with a clean tree at `abc123` and the model in the env. */
const deps = (over: Partial<ConditionsDeps> = {}): ConditionsDeps => ({
  git: async (args) => (args[0] === "rev-parse" ? "abc123\n" : ""),
  env: { OLLAMA_MODEL: "qwen3.8:27b", OLLAMA_HOST: "http://192.168.90.217:11434" },
  ...over,
});

describe("collectConditions", () => {
  test("the commit, a clean tree, the model and host, each skill's state and the data's hash", async () => {
    const conditions = await collectConditions({ jira: { body: "the skill body" }, confluence: "off" }, dir, deps());
    expect(conditions).toEqual({
      commit: "abc123",
      clean: true,
      model: "qwen3.8:27b",
      host: "http://192.168.90.217:11434",
      settings: { think: true },
      skills: { jira: expect.stringMatching(/^[0-9a-f]{64}$/), confluence: "off" },
      data: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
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
  test("the main model's settings, as the instance gets them from the env", async () => {
    const env = { OLLAMA_THINK: "false", OLLAMA_TEMPERATURE: "0.2", OLLAMA_TOP_P: "", OLLAMA_TOP_K: "20" };
    const conditions = await collectConditions({ jira: { body: "b" } }, dir, deps({ env }));
    expect(conditions.settings).toEqual({ think: false, temperature: 0.2, topK: 20 });
    expect(Object.keys(conditions.settings ?? {})).toEqual(["think", "temperature", "topK"]);
  });

  test("an unset model or host is recorded as empty, not guessed", async () => {
    const conditions = await collectConditions({ jira: { body: "b" } }, dir, deps({ env: {} }));
    expect([conditions.model, conditions.host]).toEqual(["", ""]);
  });
});

describe("conditionsDiffer", () => {
  const base: RunConditions = { commit: "c1", clean: true, model: "m", host: "h", settings: { think: true }, skills: { jira: "s1" }, data: "d1" };

  test("two runs that differ only in the skill compare", () => {
    expect(conditionsDiffer(base, { ...base, skills: { jira: "off" } })).toEqual([]);
  });

  test("every other difference is named", () => {
    expect(conditionsDiffer(base, { ...base, commit: "c2", model: "m2", data: "d2" })).toEqual(["commit", "model", "data"]);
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
