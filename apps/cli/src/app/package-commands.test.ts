/**
 * The commands an app's packages add to mfw (`mercury.commands` in a
 * package's package.json): what a declaration says, what makes it unusable,
 * and which of the app's packages mfw reads them from.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appPackageCommands, readPackageCommands } from "./package-commands.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "mercury-package-commands-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

/** A package folder at `dir` holding the files in `files` (empty bodies). */
function packageDir(dir: string, files: string[] = []): string {
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), "");
  }
  return dir;
}

/** A manifest declaring `commands`. */
const declaring = (commands: unknown) => ({ name: "@acme/tool", mercury: { commands } });

const vault = { script: "vault-cli.ts", description: "wiki vault maintenance", runsIn: "container" };

describe("readPackageCommands", () => {
  test("a declaration: name, script, description and where it runs", () => {
    const dir = packageDir(join(base, "wiki"), ["vault-cli.ts"]);
    expect(readPackageCommands(declaring({ vault }), dir)).toEqual([
      { name: "vault", script: "vault-cli.ts", description: "wiki vault maintenance", runsIn: "container" },
    ]);
  });

  test("several commands from one package, in the declaration's order, a script in a subfolder", () => {
    const dir = packageDir(join(base, "tool"), ["bin/a.ts", "b.ts"]);
    const commands = readPackageCommands(
      declaring({
        "tool-a": { script: "bin/a.ts", description: "first", runsIn: "host" },
        b: { script: "b.ts", description: "second", runsIn: "container" },
      }),
      dir,
    );
    expect(commands.map((c) => [c.name, c.script, c.runsIn])).toEqual([
      ["tool-a", "bin/a.ts", "host"],
      ["b", "b.ts", "container"],
    ]);
  });

  test("a package with no mercury field, or no commands in it, declares nothing", () => {
    const dir = packageDir(join(base, "plain"));
    expect(readPackageCommands({ name: "plain" }, dir)).toEqual([]);
    expect(readPackageCommands({ name: "plain", mercury: { cliCredentials: {} } }, dir)).toEqual([]);
  });

  test.each([
    ["a name not in lowercase words joined by hyphens", { Vault: vault }, `command "Vault": a name is lowercase words joined by hyphens`],
    ["a name with a trailing hyphen", { "vault-": vault }, `command "vault-": a name is lowercase words joined by hyphens`],
    ["no script", { vault: { ...vault, script: undefined } }, `command "vault": script must be a path inside the package`],
    ["a script outside the package", { vault: { ...vault, script: "../x.ts" } }, `command "vault": script must be a path inside the package`],
    ["an absolute script", { vault: { ...vault, script: "/etc/x.ts" } }, `command "vault": script must be a path inside the package`],
    ["a script that isn't there", { vault: { ...vault, script: "missing.ts" } }, `command "vault": script missing.ts doesn't exist`],
    ["no description", { vault: { ...vault, description: undefined } }, `command "vault": description must be a non-empty line`],
    ["a description over more lines", { vault: { ...vault, description: "a\nb" } }, `command "vault": description must be a non-empty line`],
    ["an unknown runsIn", { vault: { ...vault, runsIn: "docker" } }, `command "vault": runsIn must be "host" or "container"`],
    ["an unknown field", { vault: { ...vault, shell: true } }, `command "vault": unknown field "shell"`],
    ["a command that isn't an object", { vault: "vault-cli.ts" }, `command "vault": expected an object`],
  ])("%s is refused", (_case, commands, message) => {
    const dir = packageDir(join(base, "wiki"), ["vault-cli.ts"]);
    expect(() => readPackageCommands(declaring(commands), dir)).toThrow(`invalid mercury.commands: ${message}`);
  });

  test("commands that aren't an object are refused", () => {
    const dir = packageDir(join(base, "wiki"));
    expect(() => readPackageCommands(declaring(["vault"]), dir)).toThrow("invalid mercury.commands: expected an object of commands by name");
  });
});

describe("appPackageCommands", () => {
  let app: string;
  beforeEach(() => {
    app = join(base, "my-agent");
    mkdirSync(app);
  });

  /** Writes the app's manifest. */
  function manifest(deps: Record<string, string>, devDeps: Record<string, string> = {}): void {
    writeFileSync(join(app, "package.json"), JSON.stringify({ name: "my-agent", dependencies: deps, devDependencies: devDeps }));
  }

  /** Installs `name` in the app's node_modules with `manifest`, and empty files for every script it declares. */
  function installed(name: string, pkg: Record<string, unknown>): void {
    const dir = join(app, "node_modules", name);
    const commands = ((pkg.mercury as { commands?: Record<string, { script?: string }> } | undefined)?.commands ?? {}) as Record<string, { script?: string }>;
    packageDir(dir, Object.values(commands).flatMap((c) => (typeof c.script === "string" && !c.script.includes("..") ? [c.script] : [])));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name, ...pkg }));
  }

  test("the commands of dependencies and devDependencies, with their package, in the manifest's order", () => {
    manifest({ "@mercury-fw/wiki": "^1", "@mercury-fw/core": "^1" }, { "@mercury-fw/model-bench": "^1" });
    installed("@mercury-fw/wiki", { mercury: { commands: { vault } } });
    installed("@mercury-fw/core", {});
    installed("@mercury-fw/model-bench", { mercury: { commands: { bench: { script: "src/bin.ts", description: "measures models", runsIn: "host" } } } });
    const found = appPackageCommands(app, ["start"]);
    expect(found.problems).toEqual([]);
    expect(found.notInstalled).toEqual([]);
    expect(found.commands).toEqual([
      { name: "vault", package: "@mercury-fw/wiki", script: "vault-cli.ts", description: "wiki vault maintenance", runsIn: "container", dev: false },
      { name: "bench", package: "@mercury-fw/model-bench", script: "src/bin.ts", description: "measures models", runsIn: "host", dev: true },
    ]);
  });

  test("a local plugin, a workspace dependency, is found through its link in node_modules", () => {
    manifest({ "@my-agent/plugin-guest-wifi": "workspace:*" });
    const plugin = packageDir(join(app, "plugins", "guest-wifi"), ["wifi-cli.ts"]);
    writeFileSync(
      join(plugin, "package.json"),
      JSON.stringify({ name: "@my-agent/plugin-guest-wifi", mercury: { commands: { wifi: { script: "wifi-cli.ts", description: "the guest network", runsIn: "host" } } } }),
    );
    mkdirSync(join(app, "node_modules", "@my-agent"), { recursive: true });
    symlinkSync(plugin, join(app, "node_modules", "@my-agent", "plugin-guest-wifi"));
    expect(appPackageCommands(app, []).commands.map((c) => [c.name, c.package])).toEqual([["wifi", "@my-agent/plugin-guest-wifi"]]);
  });

  test("a dependency not installed is left out and named, not a problem", () => {
    manifest({ "@mercury-fw/wiki": "^1" });
    const found = appPackageCommands(app, []);
    expect(found).toEqual({ commands: [], problems: [], notInstalled: ["@mercury-fw/wiki"], dependencies: ["@mercury-fw/wiki"] });
  });

  test("a malformed declaration is a problem naming its package", () => {
    manifest({ "@acme/tool": "^1" });
    installed("@acme/tool", { mercury: { commands: { vault: { ...vault, runsIn: "docker" } } } });
    expect(appPackageCommands(app, []).problems).toEqual([`@acme/tool: invalid mercury.commands: command "vault": runsIn must be "host" or "container"`]);
  });

  test("every malformed command of a package is a problem of its own, not only the first", () => {
    manifest({ "@acme/tool": "^1" });
    installed("@acme/tool", { mercury: { commands: { a: { ...vault, runsIn: "docker" }, ok: vault, B: vault } } });
    expect(appPackageCommands(app, []).problems).toEqual([
      `@acme/tool: invalid mercury.commands: command "a": runsIn must be "host" or "container"`,
      `@acme/tool: invalid mercury.commands: command "B": a name is lowercase words joined by hyphens`,
    ]);
  });

  test("the app's dependencies, installed or not, by name", () => {
    manifest({ "@mercury-fw/wiki": "^1" }, { "@acme/dev": "^1" });
    installed("@mercury-fw/wiki", {});
    expect(appPackageCommands(app, []).dependencies).toEqual(["@mercury-fw/wiki", "@acme/dev"]);
  });

  test("a name of mfw's own commands is a problem", () => {
    manifest({ "@acme/tool": "^1" });
    installed("@acme/tool", { mercury: { commands: { start: { ...vault, script: "start.ts" } } } });
    expect(appPackageCommands(app, ["start", "stop"]).problems).toEqual([`@acme/tool declares "start", one of mfw's own commands`]);
  });

  test("the same name from two packages is a problem naming both, and neither is exposed", () => {
    manifest({ "@acme/a": "^1", "@acme/b": "^1" });
    installed("@acme/a", { mercury: { commands: { sync: { ...vault, script: "a.ts" } } } });
    installed("@acme/b", { mercury: { commands: { sync: { ...vault, script: "b.ts" } } } });
    const found = appPackageCommands(app, []);
    expect(found.problems).toEqual([`@acme/a and @acme/b both declare "sync"`]);
    expect(found.commands).toEqual([]);
  });

  test("a container command from a devDependency is a problem: the image installs without them", () => {
    manifest({}, { "@acme/tool": "^1" });
    installed("@acme/tool", { mercury: { commands: { vault } } });
    expect(appPackageCommands(app, []).problems).toEqual([
      `@acme/tool declares "vault" to run in the container, but it's a devDependency: the image installs without them, so make it a dependency or run the command on the host`,
    ]);
  });
});
