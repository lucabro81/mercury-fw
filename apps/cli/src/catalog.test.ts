/**
 * The catalog is hand-written (until plugins describe themselves through the
 * registry), so these tests are what keeps it honest against the packages it
 * names: a renamed export, a moved package or a plugin whose name drifts from
 * its catalog id fails here instead of in an app the CLI just scaffolded.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOG, findEntry, type EnvVar } from "./catalog.ts";
import { readPackageEnv, type EnvDeclaration } from "./package-env.ts";
import { CORE_ENV, entryPackages } from "./render.ts";

/** The repo's `packages/`. */
const PACKAGES = join(import.meta.dir, "..", "..", "..", "packages");

/** Every workspace package's `mercury.env`, by package name. */
function packagesEnv(): Map<string, EnvDeclaration[]> {
  const env = new Map<string, EnvDeclaration[]>();
  const folders = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  for (const bucket of folders(PACKAGES)) {
    for (const dir of folders(join(PACKAGES, bucket))) {
      const manifest = join(PACKAGES, bucket, dir, "package.json");
      if (!existsSync(manifest)) continue;
      const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { name: string };
      env.set(pkg.name, readPackageEnv(pkg));
    }
  }
  return env;
}

/** A declared variable as the catalog writes it in the app's env example. */
function asCatalogVar(d: EnvDeclaration): EnvVar {
  return { name: d.name, comment: d.required ? `Required: ${d.description}` : d.description, ...(d.example ? { value: d.example } : {}) };
}

// The catalog keeps its own copy of each package's variables until `mfw
// create` reads them from the packages: these keep the two the same.
describe("CATALOG's env vars and the packages' mercury.env", () => {
  const declared = packagesEnv();
  const owners = new Map<string, Array<{ pkg: string; v: EnvDeclaration }>>();
  for (const [pkg, vars] of declared) for (const v of vars) owners.set(v.name, [...(owners.get(v.name) ?? []), { pkg, v }]);

  test("no variable is declared by two packages", () => {
    for (const [name, list] of owners) expect(list.map((o) => o.pkg), name).toHaveLength(1);
  });

  test("every catalog variable is declared by one of its entry's packages, worded the same", () => {
    for (const entry of CATALOG) {
      for (const v of entry.env) {
        const owner = owners.get(v.name)?.[0];
        expect(owner, `${v.name} isn't declared by any package`).toBeDefined();
        expect(entryPackages(entry), `${v.name} is declared by ${owner!.pkg}`).toContain(owner!.pkg);
        expect(asCatalogVar(owner!.v)).toEqual(v);
      }
    }
  });

  test("the core's env lines for a package's variable are worded as the package declares it", () => {
    for (const v of CORE_ENV) {
      const owner = owners.get(v.name)?.[0];
      if (owner) expect(asCatalogVar(owner.v)).toEqual(v);
    }
  });

  test("every variable a catalog package declares is in the env example the catalog writes", () => {
    const written = new Set([...CATALOG.flatMap((e) => e.env.map((v) => v.name)), ...CORE_ENV.map((v) => v.name)]);
    for (const pkg of new Set(CATALOG.flatMap(entryPackages))) {
      for (const v of declared.get(pkg) ?? []) expect(written.has(v.name), `${pkg} declares ${v.name}`).toBe(true);
    }
  });
});

describe("CATALOG", () => {
  test("lists the first-party channels and tool plugins", () => {
    expect(CATALOG.map((e) => `${e.kind}:${e.id}`)).toEqual([
      "channel:google-chat",
      "channel:http",
      "auth:oidc",
      "auth:static",
      "tool:jira",
      "tool:bitbucket",
      "tool:atlassian-admin",
      "tool:zitadel",
      "tool:web-search",
      "tool:confluence",
      "directory:static",
      "directory:zitadel",
    ]);
  });

  test("every entry's package exports what the catalog says, named as its id", async () => {
    for (const entry of CATALOG.filter((e) => e.build === undefined)) {
      const mod = (await import(entry.package)) as Record<string, { name?: unknown } | undefined>;
      const raw = mod[entry.exportName] as unknown;
      expect(raw, `${entry.package} has no export ${entry.exportName}`).toBeDefined();
      const exported = (entry.factory ? (raw as () => { name?: unknown })() : raw) as { name?: unknown } | undefined;
      // The id is what the CLI calls a plugin, so it must be the name the
      // plugin loads under (the logs and `dependsOn` use it). A directory's
      // name prefixes its people's keys instead, so its id is the choice's.
      if (entry.kind !== "directory") expect(exported?.name).toBe(entry.id);
    }
  });

  test("a plugin built by a call: every name its config imports exists, and web search builds as web-search", async () => {
    for (const entry of CATALOG.filter((e) => e.build !== undefined)) {
      for (const { names, package: pkg } of [{ names: entry.exportName, package: entry.package }, ...entry.build!.imports]) {
        const mod = (await import(pkg)) as Record<string, unknown>;
        for (const name of names.split(",").map((n) => n.trim())) {
          expect(mod[name], `${pkg} has no export ${name}`).toBeDefined();
        }
      }
    }
    const { webSearchPlugin } = await import("@mercury-fw/plugin-web-search");
    const { searxngBackend } = await import("@mercury-fw/web-search-searxng");
    expect(webSearchPlugin({ backend: searxngBackend({ url: "http://searxng:8080" }) }).name).toBe("web-search");
  });

  test("every env var has a comment, and no var is declared twice", () => {
    const names = CATALOG.flatMap((e) => e.env.map((v) => v.name));
    expect(new Set(names).size).toBe(names.length);
    for (const v of CATALOG.flatMap((e) => e.env)) {
      expect(v.comment.length).toBeGreaterThan(0);
    }
  });
});

describe("findEntry", () => {
  test("returns the entry of that kind with that id", () => {
    expect(findEntry("tool", "jira")?.package).toBe("@mercury-fw/plugin-jira");
    expect(findEntry("channel", "http")?.exportName).toBe("httpChannel");
    expect(findEntry("auth", "static")?.package).toBe("@mercury-fw/auth-static");
    expect(findEntry("directory", "zitadel")?.exportName).toBe("zitadelDirectory");
  });

  test("returns undefined for an unknown id or the wrong kind", () => {
    expect(findEntry("tool", "slack")).toBeUndefined();
    expect(findEntry("channel", "jira")).toBeUndefined();
  });
});
