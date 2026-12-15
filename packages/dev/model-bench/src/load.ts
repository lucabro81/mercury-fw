/**
 * Finds a suite: the default export of `suites/<name>/index.ts` in this app.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Suite } from "./contract.ts";

/** The repo this app is in. */
export const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

/** This app's suites folder. */
export const SUITES_DIR = join(import.meta.dir, "..", "suites");

/** What a suite name may be: its folder's. */
const SUITE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Where the suite `name` is, in the suites folder `dir`. */
export function suitePath(name: string, dir: string = SUITES_DIR): string {
  if (!SUITE_NAME.test(name)) throw new Error(`"${name}" isn't a suite name`);
  return join(dir, name, "index.ts");
}

/** Whether `value` has a suite's fields. */
function isSuite(value: unknown): value is Suite {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  const fixtures = s.fixtures === undefined || Array.isArray(s.fixtures) || typeof s.fixtures === "function";
  return typeof s.compose === "function" && fixtures && Array.isArray(s.tasks);
}

/** The suite `name`, the default export of its `index.ts` in `dir`. */
export async function loadSuite(name: string, dir: string = SUITES_DIR): Promise<Suite> {
  const path = suitePath(name, dir);
  if (!existsSync(path)) throw new Error(`no suite "${name}": no ${path}`);
  const module = (await import(path)) as { default?: unknown };
  if (!isSuite(module.default)) {
    throw new Error(`the ${name} suite's index.ts doesn't export a suite: it needs compose and tasks`);
  }
  return module.default;
}
