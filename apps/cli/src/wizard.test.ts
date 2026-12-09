/**
 * The questions `mfw create` asks, driven with fake prompts that answer from
 * a script and record what was asked: which template first; the names, the
 * role and the remote only for `minimal`; "Add packages?" unless `--packages`
 * said; the list's packages added to the template's; a cancel anywhere
 * writes nothing.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CreateArgs } from "./args.ts";
import { readManifest, type PackageManifest } from "./manifests.ts";
import { findTemplate } from "./templates.ts";
import { askAnswers, type WizardUi } from "./wizard.ts";

/** What every package in the repo declares. */
const manifests: Map<string, PackageManifest> = (() => {
  const root = join(import.meta.dir, "../../../packages");
  const found = new Map<string, PackageManifest>();
  for (const bucket of readdirSync(root)) {
    for (const dir of readdirSync(join(root, bucket))) {
      const file = join(root, bucket, dir, "package.json");
      if (!existsSync(file)) continue;
      const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      if (raw.version !== undefined) found.set(String(raw.name), readManifest(raw));
    }
  }
  return found;
})();

const CANCEL = Symbol("clack:cancel");

/** Fake prompts: each answer is taken in order from `answers` (undefined takes the prompt's default, CANCEL cancels); `asked` records each question. */
function fakeUi(answers: Array<string | boolean | string[] | symbol | undefined>, picked: string[] | symbol = []) {
  const asked: string[] = [];
  const queue = [...answers];
  const next = <T>(fallback: T): T | symbol => {
    const a = queue.shift();
    return (a === undefined ? fallback : a) as T | symbol;
  };
  const ui: WizardUi = {
    intro: () => {},
    select: async (o) => {
      asked.push(`select: ${o.message}`);
      return next(o.initialValue ?? "");
    },
    text: async (o) => {
      asked.push(`text: ${o.message}`);
      return next(o.defaultValue ?? "");
    },
    confirm: async (o) => {
      asked.push(`confirm: ${o.message}`);
      return next(o.initialValue ?? true);
    },
    note: () => {},
    cancel: () => {
      asked.push("cancelled");
    },
    pickPackages: async (o) => {
      asked.push(`list: ${o.message}`);
      return picked;
    },
  };
  return { ui, asked };
}

const args = (over: Partial<CreateArgs> = {}): CreateArgs => ({ dir: "demo", yes: false, install: true, git: true, ...over });

describe("askAnswers", () => {
  test("minimal asks the names, the role and the remote, each with its default, then whether to add packages", async () => {
    // template (default minimal), name, assistant, role, remote, add packages (No), confirm.
    const { ui, asked } = fakeUi([undefined, undefined, undefined, undefined, "", false, true]);
    const answers = await askAnswers(args(), "/tmp/demo", manifests, ui);
    expect(asked).toEqual([
      "select: Which template?",
      "text: App name",
      "text: Assistant name",
      'text: Mercury is… (completes "You are Mercury, …")',
      "text: Git remote for origin (empty: none, add it later)",
      "confirm: Add packages?",
      "confirm: Create it in /tmp/demo?",
    ]);
    expect(answers).toEqual({
      name: "demo",
      assistantName: "Mercury",
      role: "an internal assistant",
      template: "minimal",
      packages: ["channel-http", "auth-static"],
    });
  });

  test("another template asks none of them: its own role, the folder's name, no remote", async () => {
    const { ui, asked } = fakeUi(["jira-assistant", false, true]);
    const answers = await askAnswers(args(), "/tmp/demo", manifests, ui);
    expect(asked).toEqual(["select: Which template?", "confirm: Add packages?", "confirm: Create it in /tmp/demo?"]);
    expect(answers).toEqual({
      name: "demo",
      assistantName: "Mercury",
      role: findTemplate("jira-assistant")!.role!,
      template: "jira-assistant",
      packages: findTemplate("jira-assistant")!.packages,
    });
  });

  test("--template skips the first question; no repository, no remote asked", async () => {
    const { ui, asked } = fakeUi([undefined, undefined, undefined, false, true]);
    await askAnswers(args({ template: "minimal", git: false }), "/tmp/demo", manifests, ui);
    expect(asked).not.toContain("select: Which template?");
    expect(asked).not.toContain("text: Git remote for origin (empty: none, add it later)");
  });

  test("yes to Add packages: the list, without the template's, and what it picked added to them", async () => {
    const { ui, asked } = fakeUi(["complete", true, true], ["plugin-jira"]);
    const answers = await askAnswers(args(), "/tmp/demo", manifests, ui);
    expect(asked).toContain("list: Packages to add (space to tick)");
    expect(answers?.packages).toEqual([...findTemplate("complete")!.packages, "plugin-jira"]);
  });

  test("--packages: no Add packages question, the packages added with what they need", async () => {
    const { ui, asked } = fakeUi(["conversational", true]);
    const answers = await askAnswers(args({ packages: ["memory"] }), "/tmp/demo", manifests, ui);
    expect(asked).toEqual(["select: Which template?", "confirm: Create it in /tmp/demo?"]);
    expect([...answers!.packages].sort()).toEqual(["auth-static", "channel-http", "conversation-window", "memory", "store-qdrant"]);
  });

  test.each([
    ["the template", [CANCEL]],
    ["the app name", [undefined, CANCEL]],
    ["the assistant name", [undefined, undefined, CANCEL]],
    ["the role", [undefined, undefined, undefined, CANCEL]],
    ["the remote", [undefined, undefined, undefined, undefined, CANCEL]],
    ["Add packages?", [undefined, undefined, undefined, undefined, "", CANCEL]],
    ["the confirmation", [undefined, undefined, undefined, undefined, "", false, CANCEL]],
    ["a no to the confirmation", [undefined, undefined, undefined, undefined, "", false, false]],
  ] as const)("a cancel at %s writes nothing", async (_at, answers) => {
    const { ui, asked } = fakeUi([...answers]);
    expect(await askAnswers(args(), "/tmp/demo", manifests, ui)).toBeUndefined();
    expect(asked.at(-1)).toBe("cancelled");
  });

  test("a cancelled list writes nothing", async () => {
    const { ui, asked } = fakeUi(["complete", true], CANCEL);
    expect(await askAnswers(args(), "/tmp/demo", manifests, ui)).toBeUndefined();
    expect(asked.at(-1)).toBe("cancelled");
  });
});
