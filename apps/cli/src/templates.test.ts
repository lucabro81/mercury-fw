/**
 * The templates `mfw create` offers are hand-written, like the catalog: these
 * tests keep each one honest against the catalog it builds on, against what
 * its packages declare they need (a template whose app wouldn't start fails
 * here), and against the tools its e2e test checks, so a renamed plugin or
 * tool fails here instead of in an app someone just created.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CATALOG, entryCapabilities } from "./catalog.ts";
import { readPackageCapabilities } from "./package-capabilities.ts";
import { createSelection } from "./selection.ts";
import { findTemplate, TEMPLATES } from "./templates.ts";

/** The catalog's entries with the capabilities their package.json in the repo declares. */
function repoEntries() {
  const root = join(import.meta.dir, "../../../packages");
  const manifests = new Map<string, Record<string, unknown>>();
  for (const bucket of readdirSync(root)) {
    for (const dir of readdirSync(join(root, bucket))) {
      try {
        const pkg = JSON.parse(readFileSync(join(root, bucket, dir, "package.json"), "utf8")) as Record<string, unknown>;
        manifests.set(String(pkg.name), pkg);
      } catch {
        // not a package folder
      }
    }
  }
  return CATALOG.map((e) => ({ id: e.id, capabilities: entryCapabilities(e, readPackageCapabilities(manifests.get(e.package))) }));
}

/** The plugins that ship a skill: only their templates' tests may check it's loaded. */
const SKILLS = new Set(["plugin-jira", "plugin-confluence"]);

/** Each tool plugin's name at runtime (what an e2e test's `plugins` lists) and the tools its test may name. */
const TOOLS: Record<string, { name: string; tools: string[] }> = {
  "plugin-jira": { name: "jira", tools: ["jiraCommand"] },
  "plugin-confluence": { name: "confluence", tools: ["confluenceCommand"] },
  "plugin-web-search": { name: "web-search", tools: ["web_search", "web_fetch"] },
};

describe("TEMPLATES", () => {
  test("from the smallest to the agents set up for a task, in that order", () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(["minimal", "conversational", "complete", "knowledge-base", "jira-assistant", "web-researcher"]);
  });

  test("only minimal asks the names, the role and the remote", () => {
    expect(TEMPLATES.filter((t) => t.asks).map((t) => t.id)).toEqual(["minimal"]);
  });

  test("minimal is the HTTP channel and a static token; conversational adds the conversation; complete has the whole memory", () => {
    expect(findTemplate("minimal")?.packages).toEqual(["channel-http", "auth-static"]);
    expect(findTemplate("conversational")?.packages).toEqual(["channel-http", "auth-static", "conversation-window"]);
    expect(findTemplate("complete")?.packages).toEqual([
      "channel-http",
      "auth-oidc",
      "conversation-window",
      "wiki",
      "memory",
      "archive",
      "titles",
      "profile",
      "corrections",
      "store-qdrant",
      "trace-jsonl",
    ]);
  });

  test.each(TEMPLATES.map((t) => [t.id, t] as const))("%s's packages are in the catalog, each once", (_id, template) => {
    const ids = CATALOG.map((e) => e.id);
    for (const id of template.packages) expect(ids).toContain(id);
    expect(new Set(template.packages).size).toBe(template.packages.length);
  });

  // A template whose packages need what none of them provides makes an app that doesn't start.
  test.each(TEMPLATES.map((t) => [t.id, t] as const))("%s needs nothing it doesn't have, and nothing in it clashes", (_id, template) => {
    const selection = createSelection(repoEntries());
    expect(selection.pick(template.packages)).toEqual([]);
    // Nothing came along: the template already has all it needs.
    expect([...selection.chosen()].sort()).toEqual([...template.packages].sort());
  });

  test.each(TEMPLATES.map((t) => [t.id, t] as const))("%s has a title and a one-line summary; a role, when it has one, follows \"You are <name>, \"", (_id, template) => {
    expect(template.title.length).toBeGreaterThan(0);
    expect(template.summary).not.toContain("\n");
    if (template.role !== undefined) {
      expect(template.role).toMatch(/^[a-z]/);
      expect(template.role).not.toMatch(/\.$/);
    }
  });

  const tasks = TEMPLATES.filter((t) => t.e2e !== undefined);

  test("the agents set up for a task are the ones with an e2e test, a role and a README section", () => {
    expect(tasks.map((t) => t.id)).toEqual(["knowledge-base", "jira-assistant", "web-researcher"]);
    for (const t of tasks) expect([t.role !== undefined, t.readme !== undefined]).toEqual([true, true]);
  });

  test.each(tasks.map((t) => [t.id, t] as const))("%s's e2e test needs its plugins and checks only their tools", (_id, template) => {
    const plugins = template.packages.filter((id) => TOOLS[id] !== undefined);
    const e2e = template.e2e!;
    expect(e2e).toContain('import { e2e } from "@mercury-fw/cli/e2e";');
    expect(e2e).toContain(`plugins: ${JSON.stringify(plugins.map((id) => TOOLS[id]!.name))},`);
    const skills = plugins.some((p) => SKILLS.has(p)) ? ["read_skill"] : [];
    const allowed = new Set([...skills, ...plugins.flatMap((p) => TOOLS[p]!.tools)]);
    const named = [
      ...[...e2e.matchAll(/expect\.(?:call|everyCall)\("([^"]+)"/g)].map((m) => m[1]!),
      ...[...e2e.matchAll(/\.tool === "([^"]+)"/g)].map((m) => m[1]!),
    ];
    expect(named.length).toBeGreaterThan(0);
    for (const tool of named) expect(allowed).toContain(tool);
  });

  test.each(tasks.map((t) => [t.id, t] as const))("%s's README section opens with its title", (_id, template) => {
    expect(template.readme).toStartWith(`## ${template.title}\n`);
    expect(template.readme).toEndWith("\n");
  });
});

describe("findTemplate", () => {
  test("returns the template with that id", () => {
    expect(findTemplate("jira-assistant")?.packages).toContain("plugin-jira");
  });

  test("returns undefined for an id there's none of", () => {
    expect(findTemplate("nope")).toBeUndefined();
  });
});
