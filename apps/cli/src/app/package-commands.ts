/**
 * The commands an app's packages add to mfw, each declared in the package's
 * own package.json (`mercury.commands`): a name, the script that runs it, a
 * one-line description for `mfw --help`, and whether it runs on the host or
 * in a one-off container of the app. If the package is there its commands
 * exist, if it isn't they don't, and mfw knows nothing of what they do: the
 * script owns its arguments and its help. Read as data, from the app's
 * `node_modules`, without running the package's code.
 */
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize, sep } from "node:path";

/** Where a command runs: on the user's machine with Bun, or in a one-off container of the app. */
export type RunsIn = "host" | "container";

/** A command as a package declares it; `script` is relative to the package's folder. */
export type DeclaredCommand = { name: string; script: string; description: string; runsIn: RunsIn };

/** A command of one of the app's packages; `dev` when the package is a devDependency. */
export type PackageCommand = DeclaredCommand & { package: string; dev: boolean };

/** What the app's packages declare: the usable commands, the problems that
 * stop mfw (a contradiction in the app's configuration), the dependencies not
 * installed yet, and every dependency's name. */
export type AppPackageCommands = { commands: PackageCommand[]; problems: string[]; notInstalled: string[]; dependencies: string[] };

/** Lowercase words joined by hyphens, as `mfw plugin create` names a plugin. */
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const FIELDS = new Set(["script", "description", "runsIn"]);

/** Whether `script` is a relative path that stays inside the package. */
function insidePackage(script: string): boolean {
  if (script === "" || isAbsolute(script)) return false;
  const path = normalize(script);
  return path !== ".." && !path.startsWith(`..${sep}`);
}

/** One command's declaration, checked; throws with what's wrong with it. */
function readCommand(name: string, value: unknown, packageDir: string): DeclaredCommand {
  const fail = (what: string): never => {
    throw new Error(`invalid mercury.commands: command "${name}": ${what}`);
  };
  if (!NAME.test(name)) fail("a name is lowercase words joined by hyphens");
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail("expected an object");
  const fields = value as Record<string, unknown>;
  const unknown = Object.keys(fields).find((k) => !FIELDS.has(k));
  if (unknown !== undefined) fail(`unknown field "${unknown}"`);
  const { script, description, runsIn } = fields;
  if (typeof script !== "string" || !insidePackage(script)) fail("script must be a path inside the package");
  if (!existsSync(join(packageDir, script as string))) fail(`script ${script} doesn't exist`);
  if (typeof description !== "string" || description.trim() === "" || description.includes("\n")) fail("description must be a non-empty line");
  if (runsIn !== "host" && runsIn !== "container") fail(`runsIn must be "host" or "container"`);
  return { name, script: script as string, description: description as string, runsIn: runsIn as RunsIn };
}

/** The commands `pkg` declares and what's wrong with each one that can't be used. */
function checkPackageCommands(pkg: unknown, packageDir: string): { commands: DeclaredCommand[]; errors: string[] } {
  const mercury = (pkg as { mercury?: unknown } | undefined)?.mercury;
  if (typeof mercury !== "object" || mercury === null || !("commands" in mercury)) return { commands: [], errors: [] };
  const declared = (mercury as { commands: unknown }).commands;
  if (typeof declared !== "object" || declared === null || Array.isArray(declared)) {
    return { commands: [], errors: ["invalid mercury.commands: expected an object of commands by name"] };
  }
  const commands: DeclaredCommand[] = [];
  const errors: string[] = [];
  for (const [name, value] of Object.entries(declared)) {
    try {
      commands.push(readCommand(name, value, packageDir));
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return { commands, errors };
}

/**
 * The commands `pkg` (a package.json-shaped object, of the package in
 * `packageDir`) declares, in the declaration's order; none when it declares
 * nothing. A malformed declaration throws, naming every command that can't be
 * used: a typo must surface, not leave a command silently missing.
 */
export function readPackageCommands(pkg: unknown, packageDir: string): DeclaredCommand[] {
  const { commands, errors } = checkPackageCommands(pkg, packageDir);
  if (errors.length > 0) throw new Error(errors.join("; "));
  return commands;
}

/**
 * The commands the app's dependencies and devDependencies declare, read from
 * its `node_modules` (local plugins through their workspace links), in the
 * manifest's order. `builtIns` are mfw's own commands, which no package may
 * take. A malformed declaration, a built-in's name, a name two packages
 * declare (neither is kept) and a container command from a devDependency (the
 * image installs without them) are problems; a dependency not installed is
 * only named. Throws only when the app's own package.json can't be read.
 */
export function appPackageCommands(appDir: string, builtIns: string[]): AppPackageCommands {
  const manifest = JSON.parse(readFileSync(join(appDir, "package.json"), "utf-8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const packages = [
    ...Object.keys(manifest.dependencies ?? {}).map((name) => ({ name, dev: false })),
    ...Object.keys(manifest.devDependencies ?? {}).map((name) => ({ name, dev: true })),
  ];
  const found: PackageCommand[] = [];
  const problems: string[] = [];
  const notInstalled: string[] = [];
  for (const { name, dev } of packages) {
    const dir = join(appDir, "node_modules", name);
    if (!existsSync(join(dir, "package.json"))) {
      notInstalled.push(name);
      continue;
    }
    let pkg: unknown;
    try {
      pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8"));
    } catch (err) {
      problems.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    const { commands, errors } = checkPackageCommands(pkg, dir);
    for (const command of commands) found.push({ ...command, package: name, dev });
    for (const error of errors) problems.push(`${name}: ${error}`);
  }
  const clashing = new Set<string>();
  for (const c of found) {
    if (builtIns.includes(c.name)) {
      problems.push(`${c.package} declares "${c.name}", one of mfw's own commands`);
      clashing.add(c.name);
      continue;
    }
    const same = found.filter((o) => o.name === c.name);
    if (same.length > 1) {
      if (same[0] === c) problems.push(`${same.map((o) => o.package).join(" and ")} both declare "${c.name}"`);
      clashing.add(c.name);
      continue;
    }
    if (c.dev && c.runsIn === "container") {
      problems.push(
        `${c.package} declares "${c.name}" to run in the container, but it's a devDependency: the image installs without them, so make it a dependency or run the command on the host`,
      );
    }
  }
  return { commands: found.filter((c) => !clashing.has(c.name)), problems, notInstalled, dependencies: packages.map((p) => p.name) };
}
