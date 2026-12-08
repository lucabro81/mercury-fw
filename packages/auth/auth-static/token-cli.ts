#!/usr/bin/env bun
/**
 * `mfw auth-static`, the provider's own command: this package declares it
 * (`mercury.commands` in its package.json), so an app has it exactly when it
 * has the provider. mfw runs it on the host. `new-token` makes a token for a
 * caller and prints it with the line to put in `AUTH_STATIC_TOKENS`, which
 * holds the token's SHA-256 rather than the token; it writes nothing.
 */
import { createHash, randomBytes } from "node:crypto";
import { Command, CommanderError } from "commander";

/** Where the CLI prints. */
export type TokenCliIo = { out: (line: string) => void; err: (line: string) => void };

/** Prints a new token for `id` and its `AUTH_STATIC_TOKENS` line; returns the exit code. */
function newToken(id: string, displayName: string | undefined, { out, err }: TokenCliIo): number {
  if (id.trim() === "") {
    err("The id can't be empty.");
    return 1;
  }
  const token = randomBytes(32).toString("base64url");
  const hex = createHash("sha256").update(token).digest("hex");
  const user = displayName === undefined ? { id } : { id, displayName };
  out(`Token for ${id} (give it to the calling service, it isn't shown again):`);
  out(token);
  out("Add to AUTH_STATIC_TOKENS in the app's env file:");
  out(`"sha256:${hex}": ${JSON.stringify(user)}`);
  return 0;
}

/** Runs the CLI on `argv`; returns the exit code. */
export async function runTokenCli(argv: string[], io: TokenCliIo): Promise<number> {
  const lines = (write: (line: string) => void) => (text: string) => text.replace(/\n$/, "").split("\n").forEach(write);
  const result = { code: 0 };
  const program = new Command("mfw auth-static")
    .description("Makes the tokens the static auth provider accepts.")
    .helpCommand(false);
  program
    .command("new-token")
    .summary("makes a token for a caller")
    .description(
      "Makes a random token for a caller of the HTTP channel and prints it, with the line to add to AUTH_STATIC_TOKENS: the line holds the token's SHA-256, so the env file never holds the token. Give the token to the caller (a service in front of the agent sends it as Authorization: Bearer <token>); it isn't printed again. Nothing is written.",
    )
    .argument("<id>", "who the caller is, the principal's id (static:<id>)")
    .option("--display-name <name>", "the caller's name, as people read it")
    .addHelpText("after", "\nExample:\n  mfw auth-static new-token billing --display-name Billing")
    .action((id: string, opts: { displayName?: string }) => {
      result.code = newToken(id, opts.displayName, io);
    });
  const configure = (cmd: Command): void => {
    cmd.exitOverride().configureOutput({ writeOut: lines(io.out), writeErr: lines(io.err) });
    cmd.commands.forEach(configure);
  };
  configure(program);
  try {
    await program.parseAsync(argv, { from: "user" });
    return result.code;
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode;
    throw e;
  }
}

if (import.meta.main) {
  process.exit(await runTokenCli(process.argv.slice(2), { out: (line) => console.log(line), err: (line) => console.error(line) }));
}
