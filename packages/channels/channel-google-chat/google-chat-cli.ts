#!/usr/bin/env bun
/**
 * `mfw google-chat`, the channel's own command: this package declares it
 * (`mercury.commands` in its package.json), so an app has it exactly when it
 * has the channel. mfw runs it on the host, from the folder it was run in,
 * with the app's folder in `MFW_APP_DIR`. `set-key` writes the Chat app's
 * service account key (and the Pub/Sub subscription) into the app's env
 * file; the key is never printed.
 */
import { join, resolve } from "node:path";
import { Command, CommanderError } from "commander";
import { readServiceAccountKey, setEnvVar } from "./env-file.ts";

/** Where the CLI writes and prints: `appDir` is the app's folder (empty
 * outside mfw), `cwd` the folder a relative key file is read from. */
export type GoogleChatCliIo = { appDir: string; cwd: string; out: (line: string) => void; err: (line: string) => void };

/** The help's closing paragraph: mfw runs `google-chat` from inside an app. */
const INSIDE_AN_APP = "\nRun it from the app's folder or any folder under it (the one holding mercury.config.ts).";

/** A Pub/Sub subscription's full name. */
const SUBSCRIPTION = /^projects\/[^/]+\/subscriptions\/[^/]+$/;

/** Writes the key in `keyFile` (and `subscription`, when given) into the
 * app's env file. Everything is checked before anything is written. */
function setKey(keyFile: string, subscription: string | undefined, { appDir, cwd, out, err }: GoogleChatCliIo): number {
  if (appDir === "") {
    err("MFW_APP_DIR is not set: run it as mfw google-chat set-key, from inside the app");
    return 1;
  }
  if (subscription !== undefined && !SUBSCRIPTION.test(subscription)) {
    err(`--subscription takes projects/<project>/subscriptions/<name> (got "${subscription}").`);
    return 1;
  }
  const source = resolve(cwd, keyFile);
  let key: { clientEmail: string; privateKey: string };
  try {
    key = readServiceAccountKey(source);
  } catch (e) {
    err(e instanceof Error ? e.message : String(e));
    return 1;
  }
  const envFile = join(appDir, ".env");
  setEnvVar(envFile, "GOOGLE_CHAT_APP_CLIENT_EMAIL", key.clientEmail);
  setEnvVar(envFile, "GOOGLE_CHAT_APP_PRIVATE_KEY", key.privateKey);
  if (subscription !== undefined) setEnvVar(envFile, "GOOGLE_CHAT_PUBSUB_SUBSCRIPTION", subscription);
  const written =
    subscription === undefined
      ? "GOOGLE_CHAT_APP_CLIENT_EMAIL and GOOGLE_CHAT_APP_PRIVATE_KEY"
      : "GOOGLE_CHAT_APP_CLIENT_EMAIL, GOOGLE_CHAT_APP_PRIVATE_KEY and GOOGLE_CHAT_PUBSUB_SUBSCRIPTION";
  out(`${written} set in ${envFile}, from ${source}.`);
  out(`Delete ${source} now, the env file holds the key. mfw start applies it to a running app.`);
  return 0;
}

/** Runs the CLI on `argv`; returns the exit code. The command line is checked
 * (and the help printed) before anything is read or written. */
export async function runGoogleChatCli(argv: string[], io: GoogleChatCliIo): Promise<number> {
  const lines = (write: (line: string) => void) => (text: string) => text.replace(/\n$/, "").split("\n").forEach(write);
  const result = { code: 0 };
  const program = new Command("mfw google-chat")
    .description("Sets up the Google Chat channel of an app that has it.")
    .helpCommand(false)
    .addHelpText("after", INSIDE_AN_APP);
  program
    .command("set-key")
    .summary("writes the Chat app's key into the env file")
    .description(
      "Reads the service account key file gcloud iam service-accounts keys create writes, and sets GOOGLE_CHAT_APP_CLIENT_EMAIL and GOOGLE_CHAT_APP_PRIVATE_KEY in the app's env file (the key on one line), plus GOOGLE_CHAT_PUBSUB_SUBSCRIPTION with --subscription. Older values are replaced, the key is never printed. Delete the key file afterwards.",
    )
    .argument("<key-file>", "the service account's JSON key")
    .option("--subscription <name>", "projects/<project>/subscriptions/<name>, the subscription the Chat app's events arrive on")
    .addHelpText("after", "\nExample:\n  mfw google-chat set-key key.json --subscription projects/my-project/subscriptions/mercury-chat-sub")
    .action((keyFile: string, opts: { subscription?: string }) => {
      result.code = setKey(keyFile, opts.subscription, io);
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
  process.exit(
    await runGoogleChatCli(process.argv.slice(2), {
      appDir: process.env.MFW_APP_DIR ?? "",
      cwd: process.cwd(),
      out: (line) => console.log(line),
      err: (line) => console.error(line),
    }),
  );
}
