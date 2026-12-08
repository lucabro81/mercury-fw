/**
 * The framework's maintenance CLIs, as mfw reaches them. `mfw identity` runs
 * the core's by the path in `commands.ts`, resolved from the app's folder in
 * its container. Resolved from this package the same way (it has the core as
 * a dependency), the path has to reach an actual file: moving it, or editing
 * the constant, breaks the command and this test with it. The commands a
 * framework package declares itself (`mercury.commands`) have to pass the
 * check mfw makes on every app's packages, or an app with that package stops
 * at its first mfw command.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { IDENTITY_CLI } from "./commands.ts";
import { readPackageCommands } from "./package-commands.ts";

const cliRoot = join(import.meta.dir, "..", "..");

describe("the framework's maintenance CLIs, where mfw runs them", () => {
  test.each([
    ["identity", IDENTITY_CLI, "core"],
  ])("%s: %s exists", (_name, path, pkg) => {
    expect(path.startsWith(`node_modules/@mercury-fw/${pkg}/`)).toBe(true);
    expect(existsSync(join(cliRoot, path))).toBe(true);
  });
});

describe("the commands the framework's packages declare", () => {
  test.each([
    ["@mercury-fw/wiki", [["vault", "vault-cli.ts", "container"]]],
    ["@mercury-fw/store-qdrant", [["qdrant", "qdrant-cli.ts", "container"]]],
    ["@mercury-fw/channel-google-chat", [["google-chat", "google-chat-cli.ts", "host"]]],
    ["@mercury-fw/auth-static", [["auth-static", "token-cli.ts", "host"]]],
  ])("%s", (pkg, expected) => {
    const dir = join(cliRoot, "node_modules", pkg);
    const declared = readPackageCommands(JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")), dir);
    expect(declared.map((c) => [c.name, c.script, c.runsIn])).toEqual(expected);
  });
});
