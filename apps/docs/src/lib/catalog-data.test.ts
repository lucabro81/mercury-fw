import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { catalogPackage, repoCatalog } from "./catalog-data.ts";

describe("repoCatalog, on this repo", () => {
  test("every package an app can add or remove, and nothing else", () => {
    expect(repoCatalog().map((p) => p.slug)).toEqual([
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

  test("an unknown page slug throws", () => {
    expect(() => catalogPackage("plugin-nope")).toThrow("catalog: no package for page plugin-nope");
  });
});
