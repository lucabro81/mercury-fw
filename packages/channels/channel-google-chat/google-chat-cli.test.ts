/**
 * `mfw google-chat set-key`, the channel's own command (`mercury.commands` in
 * its package.json, run on the host with the app's folder in MFW_APP_DIR), on
 * a temporary app (an env file as `mfw create` leaves it) and a key file
 * around a key generated here: what ends up in the env file, what's printed
 * (never the key), and what's refused before writing anything.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { runGoogleChatCli } from "./google-chat-cli.ts";

const SUBSCRIPTION = "projects/proj/subscriptions/mercury-chat-sub";
const EMAIL = "bot@proj.iam.gserviceaccount.com";
/** The env file as `mfw create` writes its example, Google Chat's lines empty. */
const SCAFFOLDED = [
  "OLLAMA_HOST=http://host.docker.internal:11434",
  "# Google Chat",
  "GOOGLE_CHAT_PUBSUB_SUBSCRIPTION=",
  "GOOGLE_CHAT_APP_CLIENT_EMAIL=",
  "GOOGLE_CHAT_APP_PRIVATE_KEY=",
  "QDRANT_URL=http://qdrant:6333",
  "",
].join("\n");

let base: string;
let app: { dir: string };
let envFile: string;
let keyFile: string;
let pem: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "mercury-google-chat-cmd-"));
  app = { dir: join(base, "my-agent") };
  mkdirSync(app.dir);
  envFile = join(app.dir, [".", "env"].join(""));
  writeFileSync(envFile, SCAFFOLDED, { mode: 0o600 });
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  keyFile = join(base, "key.json");
  writeFileSync(keyFile, JSON.stringify({ type: "service_account", private_key: pem, client_email: EMAIL }));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

/** Runs the CLI with `argv` for the app, collecting what it prints; `appDir` undefined runs it outside mfw. */
async function run(argv: string[], { appDir = app.dir, cwd }: { appDir?: string; cwd?: string } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runGoogleChatCli(argv, { appDir, cwd: cwd ?? base, out: (l) => void out.push(l), err: (l) => void err.push(l) });
  return { code, out, err };
}

const setKey = (...extra: string[]) => run(["set-key", keyFile, ...extra]);

/** The env file's value for `name`, as the channel reads it. */
function envValue(name: string): string | undefined {
  const line = readFileSync(envFile, "utf-8")
    .split("\n")
    .find((l) => l.startsWith(`${name}=`));
  return line?.slice(name.length + 1);
}

describe("google-chat set-key", () => {
  test("fills the scaffolded lines in place: email, key on one line, subscription; the rest untouched", async () => {
    expect((await setKey("--subscription", SUBSCRIPTION)).code).toBe(0);
    const lines = readFileSync(envFile, "utf-8").split("\n");
    expect(lines.length).toBe(SCAFFOLDED.split("\n").length);
    expect(lines[0]).toBe("OLLAMA_HOST=http://host.docker.internal:11434");
    expect(lines[1]).toBe("# Google Chat");
    expect(lines[2]).toBe(`GOOGLE_CHAT_PUBSUB_SUBSCRIPTION=${SUBSCRIPTION}`);
    expect(lines[3]).toBe(`GOOGLE_CHAT_APP_CLIENT_EMAIL=${EMAIL}`);
    expect(lines[4]).toStartWith("GOOGLE_CHAT_APP_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\\n");
    expect(lines[5]).toBe("QDRANT_URL=http://qdrant:6333");
    // The channel's own unescape gives back the key, usable as such.
    const key = envValue("GOOGLE_CHAT_APP_PRIVATE_KEY")!.replace(/\\n/g, "\n");
    expect(key).toBe(pem);
    expect(createPrivateKey(key).asymmetricKeyType).toBe("rsa");
  });

  test("says what it wrote and what's left to do, never printing the key", async () => {
    const r = await setKey("--subscription", SUBSCRIPTION);
    expect(r.err).toEqual([]);
    expect(r.out).toEqual([
      `GOOGLE_CHAT_APP_CLIENT_EMAIL, GOOGLE_CHAT_APP_PRIVATE_KEY and GOOGLE_CHAT_PUBSUB_SUBSCRIPTION set in ${envFile}, from ${keyFile}.`,
      `Delete ${keyFile} now, the env file holds the key. mfw start applies it to a running app.`,
    ]);
    const all = r.out.join("\n");
    expect(all).not.toContain("PRIVATE KEY-----");
    expect(all).not.toContain(envValue("GOOGLE_CHAT_APP_PRIVATE_KEY")!.slice(40, 80));
  });

  test("without --subscription, the subscription line stays as it was", async () => {
    writeFileSync(envFile, SCAFFOLDED.replace("GOOGLE_CHAT_PUBSUB_SUBSCRIPTION=", `GOOGLE_CHAT_PUBSUB_SUBSCRIPTION=${SUBSCRIPTION}`));
    const r = await setKey();
    expect(r.code).toBe(0);
    expect(envValue("GOOGLE_CHAT_PUBSUB_SUBSCRIPTION")).toBe(SUBSCRIPTION);
    expect(envValue("GOOGLE_CHAT_APP_CLIENT_EMAIL")).toBe(EMAIL);
    expect(r.out[0]).toBe(`GOOGLE_CHAT_APP_CLIENT_EMAIL and GOOGLE_CHAT_APP_PRIVATE_KEY set in ${envFile}, from ${keyFile}.`);
  });

  test("replaces an older key", async () => {
    await setKey("--subscription", SUBSCRIPTION);
    writeFileSync(keyFile, JSON.stringify({ type: "service_account", private_key: "-----NEW-----\n", client_email: "new@proj.iam.gserviceaccount.com" }));
    await setKey();
    expect(envValue("GOOGLE_CHAT_APP_CLIENT_EMAIL")).toBe("new@proj.iam.gserviceaccount.com");
    expect(envValue("GOOGLE_CHAT_APP_PRIVATE_KEY")).toBe("-----NEW-----\\n");
    expect(readFileSync(envFile, "utf-8").match(/^GOOGLE_CHAT_APP_PRIVATE_KEY=/gm)?.length).toBe(1);
  });

  test("a key file given relative to the folder mfw was run in", async () => {
    const r = await run(["set-key", relative(app.dir, keyFile)], { cwd: app.dir });
    expect(r.code).toBe(0);
    expect(envValue("GOOGLE_CHAT_APP_CLIENT_EMAIL")).toBe(EMAIL);
  });

  describe("refuses before writing anything, exit 1", () => {
    test("run outside mfw: no app folder", async () => {
      const r = await run(["set-key", keyFile], { appDir: "" });
      expect(r).toEqual({ code: 1, out: [], err: ["MFW_APP_DIR is not set: run it as mfw google-chat set-key, from inside the app"] });
      expect(readFileSync(envFile, "utf-8")).toBe(SCAFFOLDED);
    });

    test("a subscription that isn't projects/<project>/subscriptions/<name>", async () => {
      for (const subscription of ["mercury-chat-sub", "projects/proj/topics/t", "projects//subscriptions/s", "projects/p/subscriptions/s/x"]) {
        const r = await setKey("--subscription", subscription);
        expect(r.code).toBe(1);
        expect(r.err).toEqual([`--subscription takes projects/<project>/subscriptions/<name> (got "${subscription}").`]);
      }
      expect(readFileSync(envFile, "utf-8")).toBe(SCAFFOLDED);
    });

    test("a key file that isn't a service account key", async () => {
      writeFileSync(keyFile, JSON.stringify({ type: "authorized_user" }));
      const r = await setKey("--subscription", SUBSCRIPTION);
      expect(r.code).toBe(1);
      expect(r.err[0]).toContain(`${keyFile} isn't a service account key`);
      expect(readFileSync(envFile, "utf-8")).toBe(SCAFFOLDED);
    });

    test.each([
      [["set-key"], "missing required argument 'key-file'"],
      [["set-key", "key.json", "--subscription"], "option '--subscription <name>' argument missing"],
      [["set-key", "a.json", "b.json"], "too many arguments"],
      [["set-ky", "a.json"], "unknown command 'set-ky'"],
    ])("%p", async (argv, message) => {
      const r = await run(argv);
      expect(r.code).toBe(1);
      expect(r.err.join("\n")).toContain(message);
      expect(readFileSync(envFile, "utf-8")).toBe(SCAFFOLDED);
    });
  });
});

// mfw asks the command for its help on the host, as for any other.
describe("help", () => {
  test.each([
    [[], ["Sets up the Google Chat channel", "set-key"]],
    [["set-key"], ["GOOGLE_CHAT_APP_PRIVATE_KEY", "<key-file>", "--subscription <name>", "mfw google-chat set-key key.json --subscription"]],
  ])("%p --help describes it, exit 0, writing nothing", async (path, texts) => {
    const r = await run([...path, "--help"], { appDir: "" });
    expect(r.code).toBe(0);
    const help = r.out.join("\n");
    expect(help).toContain("Usage: mfw google-chat");
    for (const t of texts) expect(help).toContain(t);
    expect(readFileSync(envFile, "utf-8")).toBe(SCAFFOLDED);
  });
});
