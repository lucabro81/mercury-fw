/**
 * The capabilities a package declares in its own package.json: what it can't
 * work without (`mercury.needs`), what it does more with when the app has it
 * (`mercury.uses`) and what it can give the app (`mercury.provides`). A
 * capability is a name, never a package (`vectorIndex`, `auth`, `wikiNotes`),
 * so any package providing it will do. Read as data, without running the
 * package's code: the docs site shows each package's from it, and `mfw
 * create`'s selection pairs what a package needs with what another provides.
 */

/** The three lists, each empty when the package doesn't declare it. */
export type PackageCapabilities = { needs: string[]; uses: string[]; provides: string[] };

/** camelCase: a lower-case letter, then letters and digits. */
const NAME = /^[a-z][A-Za-z0-9]*$/;

const FIELDS = ["needs", "uses", "provides"] as const;

/** One list, checked; throws with the field and everything wrong with it. */
function readList(packageName: string, field: (typeof FIELDS)[number], value: unknown): string[] {
  const fail = (problems: string[]): never => {
    throw new Error(`${packageName}: invalid mercury.${field}: ${problems.join("; ")}`);
  };
  if (value === undefined) return [];
  if (!Array.isArray(value)) return fail(["expected an array of capability names"]);
  const problems = value
    .filter((name) => typeof name !== "string" || !NAME.test(name))
    .map((name) => `"${String(name)}" isn't a capability name (camelCase, e.g. vectorIndex)`);
  const seen = new Set<unknown>();
  for (const name of value) {
    if (seen.has(name)) problems.push(`${String(name)} is listed twice`);
    seen.add(name);
  }
  if (problems.length > 0) fail(problems);
  return value as string[];
}

/**
 * The capabilities `pkg` (a package.json-shaped object) declares, each list in
 * its declaration's order. A malformed list throws, naming the package and the
 * field; so does a capability both needed and used.
 */
export function readPackageCapabilities(pkg: unknown): PackageCapabilities {
  const packageName = String((pkg as { name?: unknown } | undefined)?.name);
  const mercury = (pkg as { mercury?: unknown } | undefined)?.mercury;
  const declared = typeof mercury === "object" && mercury !== null ? (mercury as Record<string, unknown>) : {};
  const [needs, uses, provides] = FIELDS.map((field) => readList(packageName, field, declared[field])) as [string[], string[], string[]];
  const both = uses.filter((name) => needs.includes(name));
  if (both.length > 0) {
    throw new Error(`${packageName}: invalid mercury.uses: ${both.map((name) => `${name} is also in mercury.needs`).join("; ")}`);
  }
  return { needs, uses, provides };
}
