/**
 * The version each package of a new app is written against. The framework
 * packages move in lockstep with this CLI, so they take its own version; a
 * plugin or channel is versioned on its own, so it takes the registry's
 * `latest` (asked only for the ones chosen).
 */
import pkg from "../package.json";
import { registryPackageJson } from "./registry.ts";

/** The framework packages a new app can depend on: always at the CLI's version. */
export const FRAMEWORK_PACKAGES = [
  "@mercury-fw/archive",
  "@mercury-fw/cli",
  "@mercury-fw/context-files",
  "@mercury-fw/conversation-window",
  "@mercury-fw/core",
  "@mercury-fw/corrections",
  "@mercury-fw/formatter",
  "@mercury-fw/memory",
  "@mercury-fw/model-bench",
  "@mercury-fw/profile",
  "@mercury-fw/provider-ollama",
  "@mercury-fw/provider-vllm",
  "@mercury-fw/store-qdrant",
  "@mercury-fw/titles",
  "@mercury-fw/trace-jsonl",
  "@mercury-fw/wiki",
];

/** The registry asked when `MFW_REGISTRY` doesn't name another. */
export const DEFAULT_REGISTRY = "https://registry.npmjs.org";

/** The registry to ask: `value` (from `MFW_REGISTRY`) unless it's unset or
 * blank, the default otherwise. */
export function registryFrom(value: string | undefined): string {
  return value?.trim() ? value.trim() : DEFAULT_REGISTRY;
}

/** This CLI's version, which is the framework's. */
export function cliVersion(): string {
  return pkg.version;
}

/** The registry's `latest` version of `name` (see `registryPackageJson`). */
async function latestVersion(
  name: string,
  opts: { registry: string; fetchFn?: typeof fetch; timeoutMs?: number },
): Promise<string> {
  return (await registryPackageJson(name, "latest", opts)).version as string;
}

/** Maps the framework packages to the CLI's version and each of `packages`
 * (plugins, channels, auth providers) to the registry's `latest`. A package
 * in `local` (packed tarballs, `--local-packages`) takes that version instead,
 * a framework one included, and the registry isn't asked for it. Rejects
 * naming the package the registry doesn't have, or saying the registry can't
 * be reached. */
export async function appVersions(
  packages: string[],
  opts: { registry: string; fetchFn?: typeof fetch; local?: Record<string, string> },
): Promise<Record<string, string>> {
  const local = opts.local ?? {};
  const versions: Record<string, string> = Object.fromEntries(FRAMEWORK_PACKAGES.map((p) => [p, local[p] ?? cliVersion()]));
  for (const name of packages) {
    if (local[name] !== undefined) versions[name] = local[name];
  }
  const remote = packages.filter((name) => local[name] === undefined);
  const latest = await Promise.all(remote.map(async (name) => [name, await latestVersion(name, opts)] as const));
  for (const [name, version] of latest) {
    versions[name] = version;
  }
  return versions;
}

/** The registry's `latest` `@mercury-fw/cli` when it's newer than `current`
 * (this CLI's version by default), nothing otherwise: a CLI run from Bun's
 * bunx cache can be behind the release it was meant to be. Rejects like
 * `appVersions` when the registry can't answer, within `timeoutMs` (5s by
 * default: this check runs on every create, also one needing no network). */
export async function newerCli(opts: {
  registry: string;
  fetchFn?: typeof fetch;
  current?: string;
  timeoutMs?: number;
}): Promise<string | undefined> {
  const latest = await latestVersion("@mercury-fw/cli", { ...opts, timeoutMs: opts.timeoutMs ?? 5000 });
  return Bun.semver.order(latest, opts.current ?? cliVersion()) === 1 ? latest : undefined;
}
