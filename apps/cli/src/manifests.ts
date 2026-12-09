/**
 * What `mfw create` reads of each package it can write into an app: its
 * version and what its own package.json declares, the variables it reads
 * (`mercury.env`), the capabilities it needs, uses and provides, and whether
 * it keeps a CLI login (`mercury.cliCredentials`). A framework package is read
 * at this CLI's version, any other at the registry's `latest`, a packed one
 * (`--local-packages`) from its tarball.
 */
import { readPackageCapabilities, type PackageCapabilities } from "./package-capabilities.ts";
import { readPackageEnv, type EnvDeclaration } from "./package-env.ts";
import { NotOnRegistryError, registryPackageJson } from "./registry.ts";
import { cliVersion, FRAMEWORK_PACKAGES } from "./versions.ts";

/** A package as `mfw create` writes it into an app. */
export type PackageManifest = {
  name: string;
  version: string;
  env: EnvDeclaration[];
  capabilities: PackageCapabilities;
  /** It keeps a CLI login, on the app's credentials volume. */
  cliCredentials: boolean;
};

/** What a package.json-shaped object says; throws without a name or a version, or with a malformed declaration. */
export function readManifest(raw: unknown): PackageManifest {
  const pkg = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (typeof pkg.name !== "string") throw new Error("a package.json without a name");
  if (typeof pkg.version !== "string") throw new Error(`${pkg.name}: a package.json without a version`);
  const mercury = pkg.mercury;
  return {
    name: pkg.name,
    version: pkg.version,
    env: readPackageEnv(pkg),
    capabilities: readPackageCapabilities(pkg),
    cliCredentials: typeof mercury === "object" && mercury !== null && "cliCredentials" in mercury,
  };
}

/**
 * The manifests of `names`, in their order: each from `local` (the packed
 * tarballs' package.json, by name) when it's there, else from the registry,
 * a framework package at this CLI's version and any other at `latest`, asked
 * in parallel. Rejects like the registry lookup, or on a malformed declaration.
 */
export async function packageManifests(
  names: string[],
  opts: { registry: string; fetchFn?: typeof fetch; local?: Map<string, unknown> },
): Promise<Map<string, PackageManifest>> {
  const read = await Promise.all(
    names.map(async (name) => {
      const packed = opts.local?.get(name);
      const raw = packed ?? (await registryPackageJson(name, FRAMEWORK_PACKAGES.includes(name) ? cliVersion() : "latest", opts));
      return [name, readManifest(raw)] as const;
    }),
  );
  return new Map(read);
}

/**
 * The manifests of `names` the registry has, as `packageManifests` reads
 * them, and the names it doesn't have (a package published by hand the first
 * time, maybe after a CLI that offers it). Rejects when the registry can't be
 * reached, or on a malformed declaration.
 */
export async function availableManifests(
  names: string[],
  opts: { registry: string; fetchFn?: typeof fetch; local?: Map<string, unknown> },
): Promise<{ manifests: Map<string, PackageManifest>; missing: string[] }> {
  const read = await Promise.all(
    names.map(async (name) => {
      try {
        return (await packageManifests([name], opts)).get(name)!;
      } catch (err) {
        if (err instanceof NotOnRegistryError) return undefined;
        throw err;
      }
    }),
  );
  return {
    manifests: new Map(read.flatMap((m, i) => (m ? [[names[i]!, m] as const] : []))),
    missing: names.filter((_, i) => read[i] === undefined),
  };
}
