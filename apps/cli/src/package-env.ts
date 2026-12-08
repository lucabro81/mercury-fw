/**
 * The environment variables a package reads, declared in its own package.json
 * (`mercury.env`): the name, a one-line description, whether the package
 * needs it, and an example value. Read as data, without running the package's
 * code: the docs site builds each package's table from it, and `mfw create`'s
 * catalog keeps a copy that its tests check against it.
 */

/** One variable as a package declares it. */
export type EnvDeclaration = { name: string; description: string; required?: boolean; example?: string };

/** Upper-case letters, digits and underscores, starting with a letter. */
const NAME = /^[A-Z][A-Z0-9_]*$/;

const FIELDS = new Set(["name", "description", "required", "example"]);

/** One variable's declaration, checked; throws with what's wrong with it. */
function readVariable(value: unknown, index: number): EnvDeclaration {
  const label = (name: unknown) => `variable ${typeof name === "string" && name !== "" ? name : index + 1}`;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label(undefined)}: expected an object`);
  const fields = value as Record<string, unknown>;
  const { name, description, required, example } = fields;
  const fail = (what: string): never => {
    throw new Error(`${label(name)}: ${what}`);
  };
  const unknown = Object.keys(fields).find((k) => !FIELDS.has(k));
  if (unknown !== undefined) fail(`unknown field "${unknown}"`);
  if (typeof name !== "string" || !NAME.test(name)) fail("name must be upper-case letters, digits and underscores");
  if (typeof description !== "string" || description.trim() === "" || description.includes("\n")) fail("description must be a non-empty line");
  if (required !== undefined && typeof required !== "boolean") fail("required must be true or false");
  if (example !== undefined && (typeof example !== "string" || example === "")) fail("example must be a non-empty string");
  return fields as EnvDeclaration;
}

/**
 * The variables `pkg` (a package.json-shaped object) declares, in the
 * declaration's order; none when it declares nothing. A malformed declaration
 * throws, naming the package and every variable that's wrong.
 */
export function readPackageEnv(pkg: unknown): EnvDeclaration[] {
  const name = (pkg as { name?: unknown } | undefined)?.name;
  const fail = (problems: string[]): never => {
    throw new Error(`${String(name)}: invalid mercury.env: ${problems.join("; ")}`);
  };
  const mercury = (pkg as { mercury?: unknown } | undefined)?.mercury;
  if (typeof mercury !== "object" || mercury === null || !("env" in mercury)) return [];
  const declared = (mercury as { env: unknown }).env;
  if (!Array.isArray(declared)) return fail(["expected an array of variables"]);
  const variables: EnvDeclaration[] = [];
  const problems: string[] = [];
  declared.forEach((value, index) => {
    try {
      variables.push(readVariable(value, index));
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  });
  const seen = new Set<string>();
  for (const v of variables) {
    if (seen.has(v.name)) problems.push(`${v.name} is declared twice`);
    seen.add(v.name);
  }
  if (problems.length > 0) fail(problems);
  return variables;
}
