import { describe, expect, test } from "bun:test";
import { catalogGroups, catalogPackages, GROUPS, LIBRARIES, libraryPackages, type PackageSource } from "./catalog.ts";

/** A package under `packages/<bucket>/<dir>` with the given manifest fields. */
const source = (bucket: string, dir: string, fields: Record<string, unknown> = {}): PackageSource => ({
  bucket,
  dir,
  path: `/repo/packages/${bucket}/${dir}`,
  manifest: { name: `@mercury-fw/${dir}`, version: "1.2.3", description: `What ${dir} does.`, ...fields },
});

describe("catalogPackages", () => {
  test("every public package outside libs/, types/ and config/, with its slug, group, version and description", () => {
    const pkgs = catalogPackages([
      source("channels", "channel-http"),
      source("libs", "core"),
      source("types", "plugin-types"),
      source("config", "typescript-config", { private: true }),
      source("memory", "wiki"),
    ]);
    expect(pkgs.map((p) => [p.package, p.slug, p.bucket, p.group, p.version, p.description])).toEqual([
      ["@mercury-fw/channel-http", "channel-http", "channels", "Channels", "1.2.3", "What channel-http does."],
      ["@mercury-fw/wiki", "wiki", "memory", "Memory and context", "1.2.3", "What wiki does."],
    ]);
  });

  test("a private package is left out, whatever its bucket", () => {
    expect(catalogPackages([source("tools", "plugin-x", { private: true })])).toEqual([]);
  });

  test("ordered by group, as GROUPS lists them, then by package name", () => {
    const pkgs = catalogPackages([
      source("formatters", "formatter"),
      source("tools", "plugin-zitadel"),
      source("memory", "archive"),
      source("tools", "plugin-bitbucket"),
      source("channels", "channel-http"),
      source("traces", "trace-jsonl"),
      source("auth", "auth-static"),
      source("stores", "store-qdrant"),
      source("directories", "directory-static"),
      source("tools", "web-search-searxng"),
    ]);
    expect(pkgs.map((p) => p.slug)).toEqual([
      "channel-http",
      "auth-static",
      "directory-static",
      "plugin-bitbucket",
      "plugin-zitadel",
      "web-search-searxng",
      "archive",
      "store-qdrant",
      "trace-jsonl",
      "formatter",
    ]);
  });

  test("a package in a bucket the site has no group for stops the build, naming it", () => {
    expect(() => catalogPackages([source("widgets", "widget-x")])).toThrow(
      "catalog: @mercury-fw/widget-x is in packages/widgets/, which has no group on the site (GROUPS in apps/docs/src/lib/catalog.ts)",
    );
  });

  test("a package without a description stops the build: it's the page's description", () => {
    expect(() => catalogPackages([source("tools", "plugin-x", { description: "" })])).toThrow(
      "catalog: @mercury-fw/plugin-x has no description in its package.json",
    );
  });

  test("a package never published shows no version", () => {
    expect(catalogPackages([source("tools", "plugin-x", { version: "0.0.0" })])[0]?.version).toBeNull();
  });

  test("its variables come from mercury.env, required or not", () => {
    const [pkg] = catalogPackages([
      source("tools", "plugin-x", {
        mercury: {
          env: [
            { name: "X_SITE_URL", description: "the site", required: true },
            { name: "X_PORT", description: "Port", example: "4100" },
          ],
        },
      }),
    ]);
    expect(pkg?.env).toEqual([
      { name: "X_SITE_URL", description: "the site", required: true },
      { name: "X_PORT", description: "Port", required: false, example: "4100" },
    ]);
  });

  test("a malformed mercury.env stops the build, naming the package", () => {
    expect(() => catalogPackages([source("tools", "plugin-x", { mercury: { env: {} } })])).toThrow("@mercury-fw/plugin-x: invalid mercury.env");
  });

  test("no mercury fields: no variables, no commands, no capabilities", () => {
    const [pkg] = catalogPackages([source("tools", "plugin-x")]);
    expect(pkg?.env).toEqual([]);
    expect(pkg?.commands).toEqual([]);
    expect([pkg?.needs, pkg?.uses, pkg?.provides]).toEqual([[], [], []]);
  });

  describe("capabilities", () => {
    const catalog = () =>
      catalogPackages([
        source("memory", "memory", { mercury: { needs: ["vectorIndex", "embedding"], uses: ["wikiNotes"] } }),
        source("memory", "archive", { mercury: { needs: ["conversationStore"] } }),
        source("memory", "wiki", { mercury: { uses: ["conversationStore"], provides: ["wikiNotes"] } }),
        source("stores", "store-qdrant", { mercury: { provides: ["vectorIndex", "conversationStore"] } }),
        source("stores", "store-other", { mercury: { provides: ["vectorIndex"] } }),
        source("traces", "trace-jsonl", { mercury: { provides: ["traceSink"] } }),
      ]);
    const bySlug = (slug: string) => catalog().find((p) => p.slug === slug)!;

    test("what a package needs or uses comes with the packages providing it, by slug", () => {
      expect(bySlug("memory").needs).toEqual([
        { name: "vectorIndex", packages: ["store-other", "store-qdrant"] },
        { name: "embedding", packages: [] },
      ]);
      expect(bySlug("memory").uses).toEqual([{ name: "wikiNotes", packages: ["wiki"] }]);
    });

    test("what a package provides comes with the packages needing or using it, by slug", () => {
      expect(bySlug("store-qdrant").provides).toEqual([
        { name: "vectorIndex", packages: ["memory"] },
        { name: "conversationStore", packages: ["archive", "wiki"] },
      ]);
      expect(bySlug("trace-jsonl").provides).toEqual([{ name: "traceSink", packages: [] }]);
    });

    // A need nobody provides would be a page pointing nowhere, and an app that can't have the package.
    test("a capability needed or used that no package provides stops the build, unless the app's config meets it", () => {
      expect(() => catalogPackages([source("tools", "plugin-x", { mercury: { needs: ["fooStore"] } })])).toThrow(
        "catalog: @mercury-fw/plugin-x needs fooStore, which no package provides",
      );
      expect(() => catalogPackages([source("tools", "plugin-x", { mercury: { uses: ["fooStore"] } })])).toThrow(
        "catalog: @mercury-fw/plugin-x uses fooStore, which no package provides",
      );
      expect(catalogPackages([source("tools", "plugin-x", { mercury: { needs: ["embedding"] } })])[0]?.needs).toEqual([
        { name: "embedding", packages: [] },
      ]);
    });

    test("a malformed declaration stops the build, naming the package", () => {
      expect(() => catalogPackages([source("tools", "plugin-x", { mercury: { needs: "auth" } })])).toThrow(
        "@mercury-fw/plugin-x: invalid mercury.needs",
      );
    });
  });
});

describe("catalogGroups", () => {
  test("the packages under their group's label, in GROUPS' order, empty groups left out", () => {
    const groups = catalogGroups(catalogPackages([source("memory", "wiki"), source("channels", "channel-http"), source("memory", "archive")]));
    expect(groups.map((g) => [g.label, g.packages.map((p) => p.slug)])).toEqual([
      ["Channels", ["channel-http"]],
      ["Memory and context", ["archive", "wiki"]],
    ]);
  });

  test("every bucket of the repo's catalog has a group, in the order the site shows them", () => {
    expect(GROUPS.map((g) => g.bucket)).toEqual(["providers", "channels", "auth", "directories", "tools", "memory", "stores", "traces", "formatters", "dev"]);
  });
});

describe("libraryPackages", () => {
  const libs = [
    source("libs", "utils"),
    source("libs", "core"),
    source("libs", "kit"),
    source("libs", "confirm-engine"),
    source("libs", "cli-engine"),
    source("types", "plugin-types"),
    source("tools", "plugin-jira"),
  ];

  test("the libraries a plugin author imports, in LIBRARIES' order, and nothing else", () => {
    expect(LIBRARIES).toEqual(["kit", "cli-engine", "utils"]);
    expect(libraryPackages(libs).map((p) => [p.slug, p.group, p.version, p.description])).toEqual([
      ["kit", "Libraries", "1.2.3", "What kit does."],
      ["cli-engine", "Libraries", "1.2.3", "What cli-engine does."],
      ["utils", "Libraries", "1.2.3", "What utils does."],
    ]);
  });

  test("a listed library missing from packages/libs/ stops the build, naming it", () => {
    expect(() => libraryPackages([source("libs", "kit"), source("libs", "utils")])).toThrow(
      "catalog: the library cli-engine isn't in packages/libs/ (LIBRARIES in apps/docs/src/lib/catalog.ts)",
    );
  });

  test("a library without a description stops the build, as a catalog package does", () => {
    expect(() => libraryPackages(libs.map((s) => (s.dir === "kit" ? { ...s, manifest: { ...s.manifest, description: "" } } : s)))).toThrow(
      "catalog: @mercury-fw/kit has no description in its package.json",
    );
  });
});
