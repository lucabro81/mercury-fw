/**
 * The package catalog: every package an app can add or remove, one page each,
 * found by scanning the repo's `packages/` folders. The folder a package sits
 * in is its group on the site; the libraries, the contracts and the shared
 * config aren't added to an app, so their folders aren't in the catalog. What
 * a package reads from the environment and the `mfw` commands it brings come
 * from its own package.json (`mercury.env`, `mercury.commands`).
 */
import { readPackageCommands } from "../../../cli/src/app/package-commands.ts";
import { readPackageEnv } from "../../../cli/src/package-env.ts";

/** The catalog's groups, in the order the site shows them: a folder of `packages/` and its label. */
export const GROUPS = [
  { bucket: "channels", label: "Channels" },
  { bucket: "auth", label: "Auth providers" },
  { bucket: "directories", label: "Directories" },
  { bucket: "tools", label: "Tools" },
  { bucket: "memory", label: "Memory and context" },
  { bucket: "stores", label: "Stores" },
  { bucket: "traces", label: "Traces" },
  { bucket: "formatters", label: "Formatters" },
] as const;

/** The folders of `packages/` whose packages aren't added to an app. */
const NOT_IN_CATALOG = new Set(["libs", "types", "config"]);

/** A package as the scan finds it: its folder (`packages/<bucket>/<dir>`, at `path`) and its package.json. */
export type PackageSource = { bucket: string; dir: string; path: string; manifest: Record<string, unknown> };

/** An environment variable as the catalog shows it. */
export type CatalogEnv = { name: string; description: string; required: boolean; example?: string };

/** One package of the catalog. */
export type CatalogPackage = {
  package: string;
  /** The package name without its scope: the page's path under `/plugins/`. */
  slug: string;
  bucket: string;
  /** Its folder's label on the site. */
  group: string;
  /** `null` while the package has never been published. */
  version: string | null;
  /** The package.json's description, the page's own. */
  description: string;
  env: CatalogEnv[];
  commands: Array<{ name: string; description: string }>;
  /** The package's folder. */
  path: string;
};

/**
 * The catalog's packages, ordered by group and then by name. A private package
 * is left out. A package in a folder the site has no group for, one without a
 * description, or a malformed `mercury.env` or `mercury.commands` stops the
 * build: each would be a missing or wrong page.
 */
export function catalogPackages(sources: PackageSource[]): CatalogPackage[] {
  const packages: CatalogPackage[] = [];
  for (const source of sources) {
    if (NOT_IN_CATALOG.has(source.bucket) || source.manifest.private === true) continue;
    const group = GROUPS.find((g) => g.bucket === source.bucket);
    if (!group) {
      throw new Error(
        `catalog: ${String(source.manifest.name)} is in packages/${source.bucket}/, which has no group on the site (GROUPS in apps/docs/src/lib/catalog.ts)`,
      );
    }
    packages.push(toPackage(source, group.label));
  }
  const rank = (p: CatalogPackage) => GROUPS.findIndex((g) => g.bucket === p.bucket);
  return packages.sort((a, b) => rank(a) - rank(b) || a.package.localeCompare(b.package));
}

/** The libraries a plugin author imports, documented under Your plugins: the folders of `packages/libs/`, in this order. */
export const LIBRARIES = ["kit", "cli-engine", "utils"] as const;

/**
 * The libraries' packages, in `LIBRARIES`' order: the rest of `packages/libs/`
 * (the core is the app's, the confirm engine the core's) stays off the site. A
 * listed library that isn't there, or one without a description, stops the
 * build.
 */
export function libraryPackages(sources: PackageSource[]): CatalogPackage[] {
  return LIBRARIES.map((dir) => {
    const source = sources.find((s) => s.bucket === "libs" && s.dir === dir);
    if (!source) throw new Error(`catalog: the library ${dir} isn't in packages/libs/ (LIBRARIES in apps/docs/src/lib/catalog.ts)`);
    return toPackage(source, "Libraries");
  });
}

/** A package's page data from its folder and package.json; throws without a description or with malformed `mercury` fields. */
function toPackage({ bucket, path, manifest }: PackageSource, group: string): CatalogPackage {
  const name = String(manifest.name);
  const description = typeof manifest.description === "string" ? manifest.description.trim() : "";
  if (description === "") throw new Error(`catalog: ${name} has no description in its package.json`);
  const version = String(manifest.version);
  return {
    package: name,
    slug: name.replace(/^@[^/]+\//, ""),
    bucket,
    group,
    version: version === "0.0.0" ? null : version,
    description,
    env: readPackageEnv(manifest).map((v) => ({
      name: v.name,
      description: v.description,
      required: v.required === true,
      ...(v.example !== undefined ? { example: v.example } : {}),
    })),
    commands: readPackageCommands(manifest, path).map((c) => ({ name: c.name, description: c.description })),
    path,
  };
}

/** The packages under their group's label, in the groups' order; a group with no package is left out. */
export function catalogGroups(packages: CatalogPackage[]): Array<{ label: string; packages: CatalogPackage[] }> {
  return GROUPS.map((g) => ({ label: g.label, packages: packages.filter((p) => p.bucket === g.bucket) })).filter((g) => g.packages.length > 0);
}
