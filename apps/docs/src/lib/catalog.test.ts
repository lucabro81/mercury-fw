import { describe, expect, test } from "bun:test";
import { catalogGroups, catalogPackages, GROUPS, type PackageSource } from "./catalog.ts";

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

  test("no mercury fields: no variables and no commands", () => {
    const [pkg] = catalogPackages([source("tools", "plugin-x")]);
    expect(pkg?.env).toEqual([]);
    expect(pkg?.commands).toEqual([]);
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
    expect(GROUPS.map((g) => g.bucket)).toEqual(["channels", "auth", "directories", "tools", "memory", "stores", "traces", "formatters"]);
  });
});
