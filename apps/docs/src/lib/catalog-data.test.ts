import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalogPackage, packageSources, repoCatalog, repoLibraries } from "./catalog-data.ts";

describe("packageSources", () => {
  // Guards against a stray file in packages/ or in a bucket (macOS leaves
  // .DS_Store files around) stopping the scan with ENOTDIR.
  test("reads only folders, skipping stray files at either level", () => {
    const root = mkdtempSync(join(tmpdir(), "catalog-sources-"));
    try {
      mkdirSync(join(root, "tools", "plugin-x"), { recursive: true });
      writeFileSync(join(root, "tools", "plugin-x", "package.json"), JSON.stringify({ name: "@mercury-fw/plugin-x" }));
      mkdirSync(join(root, "tools", "no-manifest"));
      writeFileSync(join(root, ".DS_Store"), "");
      writeFileSync(join(root, "tools", ".DS_Store"), "");
      expect(packageSources(root).map((s) => [s.bucket, s.dir, s.manifest.name])).toEqual([["tools", "plugin-x", "@mercury-fw/plugin-x"]]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("repoCatalog, on this repo", () => {
  test("every package an app can add or remove, and nothing else", () => {
    expect(repoCatalog().map((p) => p.slug)).toEqual([
      "provider-ollama",
      "provider-vllm",
      "channel-google-chat",
      "channel-http",
      "auth-oidc",
      "auth-static",
      "directory-static",
      "plugin-atlassian-admin",
      "plugin-bitbucket",
      "plugin-confluence",
      "plugin-jira",
      "plugin-web-search",
      "plugin-zitadel",
      "web-search-searxng",
      "archive",
      "context-files",
      "conversation-window",
      "corrections",
      "memory",
      "profile",
      "titles",
      "wiki",
      "store-qdrant",
      "trace-jsonl",
      "formatter",
      "bench-jira",
      "model-bench",
    ]);
  });

  test("each version is the one in the package's own package.json", () => {
    for (const pkg of repoCatalog()) {
      const { version } = JSON.parse(readFileSync(join(pkg.path, "package.json"), "utf8"));
      expect(pkg.version, pkg.package).toBe(version === "0.0.0" ? null : version);
    }
  });

  test("a package's commands and variables are the ones its package.json declares", () => {
    expect(catalogPackage("auth-static").commands).toEqual([{ name: "auth-static", description: "makes the tokens the static auth provider accepts" }]);
    expect(catalogPackage("wiki").commands.map((c) => c.name)).toEqual(["vault"]);
    expect(catalogPackage("wiki").env.map((e) => e.name)).toEqual(["WIKI_VAULT_PATH"]);
    expect(catalogPackage("plugin-jira").env).toEqual([
      { name: "JIRA_SITE_URL", description: "the Jira site the issue links point to (https://<site>.atlassian.net)", required: true },
    ]);
  });

  test("the libraries are kit, cli-engine and utils, read from packages/libs/", () => {
    expect(repoLibraries().map((p) => [p.package, p.path.endsWith(`/packages/libs/${p.slug}`)])).toEqual([
      ["@mercury-fw/kit", true],
      ["@mercury-fw/cli-engine", true],
      ["@mercury-fw/utils", true],
    ]);
  });

  test("an unknown page slug throws", () => {
    expect(() => catalogPackage("plugin-nope")).toThrow("catalog: no package for page plugin-nope");
  });
});
