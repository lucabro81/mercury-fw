/**
 * The catalog for this build: every package under the repo's `packages/`,
 * read from its package.json, through `catalogPackages`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { catalogPackages, libraryPackages, type CatalogPackage, type PackageSource } from "./catalog.ts";

/** The repo's `packages/`, from the docs workspace Astro runs in (bundling moves this module, so not relative to it). */
export const PACKAGES = resolve(process.cwd(), "../../packages");

/** The folders in `dir`, any file there (a stray `.DS_Store`) left out. */
const folders = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

/** Every folder of `<root>/<bucket>/` holding a package.json, with it. */
export function packageSources(root: string): PackageSource[] {
  return folders(root).flatMap((bucket) =>
    folders(join(root, bucket)).flatMap((dir) => {
      const path = join(root, bucket, dir);
      const manifest = join(path, "package.json");
      if (!existsSync(manifest)) return [];
      return [{ bucket, dir, path, manifest: JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown> }];
    }),
  );
}

/** The catalog's packages, by group and then by name. */
export function repoCatalog(): CatalogPackage[] {
  return catalogPackages(packageSources(PACKAGES));
}

/** The libraries a plugin author imports, in the order the site lists them. */
export function repoLibraries(): CatalogPackage[] {
  return libraryPackages(packageSources(PACKAGES));
}

/** The package of one page, by its slug; throws for an unknown one. */
export function catalogPackage(slug: string): CatalogPackage {
  const pkg = repoCatalog().find((p) => p.slug === slug);
  if (!pkg) throw new Error(`catalog: no package for page ${slug}`);
  return pkg;
}
