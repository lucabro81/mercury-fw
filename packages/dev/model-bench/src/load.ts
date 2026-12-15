/**
 * Finds the suites an app can run: its own, a folder of `bench/` each with an
 * `index.ts`, and the ones its packages bring, declared in their package.json
 * (`mercury.bench`: the suite's name and its module). Packages are read as
 * data, from the app's `node_modules`; only the suite asked for is loaded.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import type { Suite } from "./contract.ts";

/** What a suite name may be: it names files, and goes in a comma-separated list. */
const SUITE_NAME = /^[a-z0-9][a-z0-9-]*$/;
const NAME_RULE = "lowercase letters, digits and hyphens";

/** A suite of the app: its module, and where it comes from (its folder in the app, or the package). */
export type FoundSuite = { name: string; entry: string; from: string };

/** The suites an app has, and the dependencies that may bring others but aren't installed yet. */
export type FoundSuites = { suites: FoundSuite[]; notInstalled: string[] };

/** Whether `path` is relative and stays inside the package. */
function insidePackage(path: string): boolean {
  if (path === "" || isAbsolute(path)) return false;
  const normal = normalize(path);
  return normal !== ".." && !normal.startsWith(`..${sep}`);
}

/** The suite the package `name`, in `dir`, declares, or undefined when it declares none; throws, naming it, on a malformed one. */
function declaredSuite(name: string, dir: string): FoundSuite | undefined {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { mercury?: { bench?: unknown } };
  const bench = pkg.mercury?.bench;
  if (bench === undefined) return undefined;
  const fail = (what: string): never => {
    throw new Error(`${name}: invalid mercury.bench: ${what}`);
  };
  if (typeof bench !== "object" || bench === null || Array.isArray(bench)) return fail("expected an object with suite and entry");
  const unknown = Object.keys(bench).find((k) => k !== "suite" && k !== "entry");
  if (unknown !== undefined) return fail(`unknown field "${unknown}"`);
  const { suite, entry } = bench as Record<string, unknown>;
  if (typeof suite !== "string" || !SUITE_NAME.test(suite)) return fail(`suite must be ${NAME_RULE}`);
  if (typeof entry !== "string" || !insidePackage(entry)) return fail("entry must be a path inside the package");
  if (!existsSync(join(dir, entry))) return fail(`entry ${entry} doesn't exist`);
  return { name: suite, entry: join(dir, entry), from: name };
}

/** The app's own suites: the folders of its `bench/` with an `index.ts`, by name. */
function ownSuites(app: string): FoundSuite[] {
  const bench = join(app, "bench");
  if (!existsSync(bench)) return [];
  return readdirSync(bench)
    .sort()
    .filter((name) => existsSync(join(bench, name, "index.ts")))
    .map((name) => {
      if (!SUITE_NAME.test(name)) throw new Error(`bench/${name}: "${name}" isn't a suite name (${NAME_RULE})`);
      return { name, entry: join(bench, name, "index.ts"), from: `bench/${name}` };
    });
}

/**
 * The suites of the app in `app`: its own first, then its packages', in its
 * package.json's order. Throws on a malformed declaration and on two suites
 * with one name, since either could be the one meant.
 */
export function findSuites(app: string): FoundSuites {
  const suites = ownSuites(app);
  const notInstalled: string[] = [];
  const path = join(app, "package.json");
  const manifest = (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {}) as Record<"dependencies" | "devDependencies", Record<string, string> | undefined>;
  for (const name of new Set(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }))) {
    const dir = join(app, "node_modules", name);
    if (!existsSync(join(dir, "package.json"))) {
      notInstalled.push(name);
      continue;
    }
    const suite = declaredSuite(name, dir);
    if (suite !== undefined) suites.push(suite);
  }
  for (const suite of suites) {
    const first = suites.find((s) => s.name === suite.name)!;
    if (first !== suite) throw new Error(`two suites are named "${suite.name}": ${first.from} and ${suite.from}`);
  }
  return { suites, notInstalled };
}

/** The suite `name` of the app in `app`; throws, saying which there are, when it has none. */
function findSuite(name: string, app: string): FoundSuite {
  const { suites, notInstalled } = findSuites(app);
  const found = suites.find((s) => s.name === name);
  if (found !== undefined) return found;
  const there =
    suites.length > 0 ? ` (there are: ${suites.map((s) => s.name).join(", ")})` : ": the app has none, in bench/<suite>/index.ts or in a package such as @mercury-fw/bench-jira";
  throw new Error(`no suite "${name}"${there}${notInstalled.length > 0 ? `; not installed yet: ${notInstalled.join(", ")} (run bun install)` : ""}`);
}

/** The folder holding everything the suite `name` is made of: its own in `bench/`, or its whole package. */
export function suiteDir(name: string, app: string): string {
  const { entry, from } = findSuite(name, app);
  // No package's name starts with a folder: only a scope has a slash after it, and it begins with @.
  return from.startsWith("bench/") ? dirname(entry) : join(app, "node_modules", from);
}

/** Whether `value` has a suite's fields. */
function isSuite(value: unknown): value is Suite {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  const fixtures = s.fixtures === undefined || Array.isArray(s.fixtures) || typeof s.fixtures === "function";
  return typeof s.compose === "function" && fixtures && Array.isArray(s.tasks);
}

/** The suite `name` of the app in `app`: the default export of its module. */
export async function loadSuite(name: string, app: string): Promise<Suite> {
  const { entry, from } = findSuite(name, app);
  const module = (await import(entry)) as { default?: unknown };
  if (!isSuite(module.default)) throw new Error(`the ${name} suite (${from}) doesn't export a suite by default: it needs compose and tasks`);
  return module.default;
}
