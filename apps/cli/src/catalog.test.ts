/**
 * The catalog is hand-written, so these tests are what keeps it honest
 * against the packages it names: a renamed export, a moved package or a
 * package the documentation site lists but `mfw create` can't add fails here
 * instead of in an app the CLI just scaffolded.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOG, CATALOG_GROUPS, entryCapabilities, findEntry } from "./catalog.ts";
import { readPackageEnv } from "./package-env.ts";
import { CORE_ENV } from "./render.ts";
import { FRAMEWORK_PACKAGES } from "./versions.ts";

/** The repo's `packages/`. */
const PACKAGES = join(import.meta.dir, "..", "..", "..", "packages");

/** Every workspace package: its folder's bucket and its package.json. */
function repoPackages(): Array<{ bucket: string; dir: string; pkg: Record<string, unknown> }> {
  const folders = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  const found = [];
  for (const bucket of folders(PACKAGES)) {
    for (const dir of folders(join(PACKAGES, bucket))) {
      const manifest = join(PACKAGES, bucket, dir, "package.json");
      if (existsSync(manifest)) found.push({ bucket, dir, pkg: JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown> });
    }
  }
  return found;
}

/** The packages the site's catalog lists that `mfw create` doesn't offer, and why. */
const NOT_OFFERED: Record<string, string> = {
  // `mfw create` adds it when a chosen tool hands over lists with starting rules.
  "@mercury-fw/formatter": "added with a tool's formatter rules",
};

describe("CATALOG", () => {
  test("every package an app can add, by group, as the site groups them", () => {
    expect(CATALOG.map((e) => `${e.group}:${e.id}`)).toEqual([
      "channels:channel-google-chat",
      "channels:channel-http",
      "auth:auth-oidc",
      "auth:auth-static",
      "directories:directory-static",
      "directories:zitadel-directory",
      "tools:plugin-jira",
      "tools:plugin-bitbucket",
      "tools:plugin-atlassian-admin",
      "tools:plugin-zitadel",
      "tools:plugin-confluence",
      "tools:plugin-web-search",
      "tools:web-search-searxng",
      "memory:conversation-window",
      "memory:context-files",
      "memory:wiki",
      "memory:memory",
      "memory:archive",
      "memory:titles",
      "memory:profile",
      "memory:corrections",
      "stores:store-qdrant",
      "traces:trace-jsonl",
      "dev:model-bench",
      "dev:bench-jira",
    ]);
  });

  test("every group has some", () => {
    for (const { group } of CATALOG_GROUPS) expect(CATALOG.some((e) => e.group === group)).toBe(true);
  });

  test("an entry's id is its package's name without the scope, and its group the package's folder", () => {
    const folders = new Map(repoPackages().map((p) => [String(p.pkg.name), p.bucket]));
    for (const entry of CATALOG) {
      expect(folders.has(entry.package), `${entry.package} isn't in packages/`).toBe(true);
      // A second entry of one package (the ZITADEL directory) names what it is, in its own group.
      if (entry.id === "zitadel-directory") continue;
      expect(folders.get(entry.package)).toBe(entry.group);
      expect(`@mercury-fw/${entry.id}`).toBe(entry.package);
    }
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length);
  });

  test("every package the documentation site's catalog lists is offered, but the ones it can't add on their own", () => {
    const offered = new Set(CATALOG.map((e) => e.package));
    const listed = repoPackages()
      .filter((p) => CATALOG_GROUPS.some((g) => g.group === p.bucket) || p.bucket === "formatters")
      .filter((p) => p.pkg.private !== true)
      .map((p) => String(p.pkg.name));
    for (const name of listed) {
      if (NOT_OFFERED[name] === undefined) expect(offered.has(name), `${name} isn't offered`).toBe(true);
      else expect(offered.has(name), `${name} is offered`).toBe(false);
    }
  });

  test("every name an entry's config imports exists, whatever else is chosen", async () => {
    // From the package's folder: the CLI doesn't depend on every package it writes into an app.
    const folders = new Map(repoPackages().map((p) => [String(p.pkg.name), join(PACKAGES, p.bucket, p.dir, "index.ts")]));
    for (const entry of CATALOG) {
      for (const has of [() => true, () => false]) {
        for (const { names, package: pkg } of entry.config(has).imports) {
          const mod = (await import(folders.get(pkg)!)) as Record<string, unknown>;
          for (const name of names.split(",").map((n) => n.trim())) expect(mod[name], `${pkg} has no export ${name}`).toBeDefined();
        }
      }
    }
  });

  test("no variable is declared by two packages, nor by a package and the core's lines", () => {
    const owners = new Map<string, string>();
    for (const { pkg } of repoPackages()) {
      for (const v of readPackageEnv(pkg)) {
        expect(owners.get(v.name), `${v.name} is declared by ${owners.get(v.name)} and ${String(pkg.name)}`).toBeUndefined();
        owners.set(v.name, String(pkg.name));
      }
    }
    // provider-ollama is every app's, never a choice of the catalog: its variable is written in the model's lines, not as a section.
    for (const v of CORE_ENV) {
      if (owners.get(v.name) === "@mercury-fw/provider-ollama") continue;
      expect(owners.get(v.name), `${v.name} is the core's`).toBeUndefined();
    }
  });

  // #456: the env example's model server line is the one provider-ollama declares, so the two can't drift apart.
  test("the model server's line in the env example is provider-ollama's own declaration", () => {
    const provider = repoPackages().find((p) => p.pkg.name === "@mercury-fw/provider-ollama")!;
    const declared = readPackageEnv(provider.pkg).find((v) => v.name === "OLLAMA_HOST")!;
    const line = CORE_ENV.find((v) => v.name === "OLLAMA_HOST")!;
    expect(line.value).toBe(declared.example);
    expect(line.comment).toBe(declared.description);
  });
});

describe("how the memory packages are wired", () => {
  const has = (...ids: string[]) => (id: string) => ids.includes(id);

  test("the conversation reopens from the store only with one, and reads the memory's summaries only with it", () => {
    const conversation = findEntry("conversation-window")!;
    expect(conversation.config(has()).declaration).toEndWith("const conversation = conversationWindow({ reopen: false });");
    expect(conversation.config(has("store-qdrant")).declaration).toEndWith("const conversation = conversationWindow();");
    expect(conversation.config(has("store-qdrant", "memory")).declaration).toEndWith("const conversation = conversationWindow({ earlier: longTermMemory });");
    expect(conversation.config(has("memory")).declaration).toEndWith("const conversation = conversationWindow({ earlier: longTermMemory, reopen: false });");
  });

  test("context-files is the profile's conversation on the same terms as the window it replaces", () => {
    const files = findEntry("context-files")!;
    expect(files.config(has()).declaration).toEndWith("const conversation = contextFiles({ reopen: false });");
    expect(files.config(has("store-qdrant")).declaration).toEndWith("const conversation = contextFiles();");
    expect(files.config(has("store-qdrant", "memory")).declaration).toEndWith("const conversation = contextFiles({ earlier: longTermMemory });");
    expect(files.config(has("memory")).declaration).toEndWith("const conversation = contextFiles({ earlier: longTermMemory, reopen: false });");
    expect(files.config(has()).imports).toEqual([{ names: "contextFiles", package: "@mercury-fw/context-files" }]);
    expect(files.config(has())).toMatchObject({ plugin: "conversation", conversation: "conversation" });
  });

  test("the wiki dreams only with a conversation store; the memory promotes facts only with the wiki", () => {
    expect(findEntry("wiki")!.config(has()).declaration).toEndWith("const teamWiki = wiki();");
    expect(findEntry("wiki")!.config(has("store-qdrant")).declaration).toEndWith("const teamWiki = wiki({ review: { dreaming: {} } });");
    expect(findEntry("memory")!.config(has()).declaration).toEndWith("const longTermMemory = memory();");
    expect(findEntry("memory")!.config(has("wiki")).declaration).toEndWith("const longTermMemory = memory({ wiki: teamWiki });");
  });
});

describe("entryCapabilities", () => {
  const declared = { needs: [], uses: [], provides: ["directory"] };

  test("an entry takes its package's declaration, unless it narrows what it provides", () => {
    expect(entryCapabilities(findEntry("plugin-zitadel")!, declared)).toEqual({ needs: [], uses: [], provides: [] });
    expect(entryCapabilities(findEntry("zitadel-directory")!, declared)).toEqual(declared);
    expect(entryCapabilities(findEntry("directory-static")!, declared)).toBe(declared);
  });
});

describe("findEntry", () => {
  test("returns the entry with that id", () => {
    expect(findEntry("plugin-jira")?.package).toBe("@mercury-fw/plugin-jira");
    expect(findEntry("zitadel-directory")?.package).toBe("@mercury-fw/plugin-zitadel");
  });

  test("returns undefined for an id there's none of", () => {
    expect(findEntry("slack")).toBeUndefined();
  });
});

describe("the framework's packages", () => {
  // The first fixed group is the framework's; the others pair a plugin with its suite for the bench, versioned on their own.
  // context-files, in the framework's fixed group, was offered without being listed there: its manifest would have been read at `latest`, not at the CLI's version.
  test("every catalog package in the fixed group is read at the CLI's version", () => {
    const config = JSON.parse(readFileSync(join(PACKAGES, "..", ".changeset", "config.json"), "utf8")) as { fixed: string[][] };
    const fixed = new Set(config.fixed[0]);
    const framework = CATALOG.map((e) => e.package).filter((p) => fixed.has(p));
    for (const p of framework) expect(FRAMEWORK_PACKAGES, p).toContain(p);
    for (const p of config.fixed.slice(1).flat()) expect(FRAMEWORK_PACKAGES, p).not.toContain(p);
  });
});
