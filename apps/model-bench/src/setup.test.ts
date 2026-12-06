import { describe, expect, test } from "bun:test";
import { parseSetups, resolveSetup, setupLabel } from "./setup.ts";

describe("parseSetups", () => {
  test("no --setup is one setup with every skill on", () => {
    expect(parseSetups([])).toEqual([{}]);
  });

  test("one --setup is one setup, its skills by name", () => {
    expect(parseSetups(["jira=off"])).toEqual([{ jira: "off" }]);
    expect(parseSetups(["jira=on,confluence=off"])).toEqual([{ jira: "on", confluence: "off" }]);
  });

  test("two --setup are two setups, in their order", () => {
    expect(parseSetups(["jira=on", "jira=off"])).toEqual([{ jira: "on" }, { jira: "off" }]);
  });

  test("a state that isn't on or off is a candidate's file", () => {
    expect(parseSetups(["jira=results/try-1/SKILL.md"])).toEqual([{ jira: { file: "results/try-1/SKILL.md" } }]);
  });

  test("spaces around items, names and states don't count", () => {
    expect(parseSetups([" jira = off , confluence=on "])).toEqual([{ jira: "off", confluence: "on" }]);
  });

  test("an empty item is refused", () => {
    expect(() => parseSetups(["jira=on,"])).toThrow('--setup "jira=on,": an empty item');
    expect(() => parseSetups([""])).toThrow('--setup "": an empty item');
  });

  test("an item that isn't skill=state is refused", () => {
    expect(() => parseSetups(["jira"])).toThrow('--setup "jira": "jira" isn\'t skill=state');
    expect(() => parseSetups(["=off"])).toThrow('--setup "=off": "=off" isn\'t skill=state');
    expect(() => parseSetups(["jira="])).toThrow('--setup "jira=": "jira=" isn\'t skill=state');
  });

  test("a skill named twice in one setup is refused", () => {
    expect(() => parseSetups(["jira=on,jira=off"])).toThrow('--setup "jira=on,jira=off" names jira twice');
  });

  test("two setups that say the same thing are refused, a skill on counting as not named", () => {
    expect(() => parseSetups(["jira=off", "jira=off"])).toThrow('--setup "jira=off" and --setup "jira=off" are the same setup');
    expect(() => parseSetups(["jira=on", "confluence=on"])).toThrow('--setup "jira=on" and --setup "confluence=on" are the same setup');
  });
});

describe("resolveSetup", () => {
  const files: Record<string, string> = { "cand.md": "candidate body" };
  const read = async (path: string) => files[path];

  test("every skill of the suite gets a state: the ones not named are on", async () => {
    expect(await resolveSetup({ jira: "off" }, ["confluence", "jira"], read)).toEqual({ confluence: "on", jira: "off" });
    expect(await resolveSetup({}, ["jira"], read)).toEqual({ jira: "on" });
  });

  test("a candidate's file is read", async () => {
    expect(await resolveSetup({ jira: { file: "cand.md" } }, ["jira"], read)).toEqual({ jira: { candidate: "candidate body" } });
  });

  test("a skill the suite doesn't have is refused, listing the ones it has", async () => {
    await expect(resolveSetup({ bitbucket: "off" }, ["confluence", "jira"], read)).rejects.toThrow(
      'the setup names "bitbucket", a skill the suite doesn\'t have (it has: confluence, jira)',
    );
  });

  test("a state that is neither on, off nor a file is refused", async () => {
    await expect(resolveSetup({ jira: { file: "of" } }, ["jira"], read)).rejects.toThrow("jira=of: not on, off or a file");
  });
});

describe("setupLabel", () => {
  test("every skill with its state, a candidate by the start of its body's hash", () => {
    expect(setupLabel({ confluence: "on", jira: "off" }, { confluence: "c", jira: "off" })).toBe("confluence on, jira off");
    expect(setupLabel({ jira: { candidate: "x" } }, { jira: "0123456789abcdef" })).toBe("jira candidate 01234567");
  });
});
