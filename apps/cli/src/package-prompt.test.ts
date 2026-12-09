/**
 * The list `mfw create` adds packages from, driven key by key: Space ticks
 * through the selection (what's needed comes along, what can't go says why),
 * Enter waits while a need has no provider picked.
 */
import { describe, expect, test } from "bun:test";
import { isCancel } from "@clack/core";
import { PassThrough } from "node:stream";
import { pickPackages } from "./package-prompt.ts";
import { createSelection, type SelectionEntry } from "./selection.ts";

const entry = (id: string, caps: { needs?: string[]; provides?: string[] } = {}): SelectionEntry => ({
  id,
  capabilities: { needs: caps.needs ?? [], uses: [], provides: caps.provides ?? [] },
});

const CATALOG = [
  entry("channel-http", { needs: ["auth"] }),
  entry("auth-oidc", { provides: ["auth"] }),
  entry("auth-static", { provides: ["auth"] }),
  entry("directory-static", { provides: ["directory"] }),
  entry("zitadel-directory", { provides: ["directory"] }),
  entry("memory", { needs: ["vectorIndex"] }),
  entry("store-qdrant", { provides: ["vectorIndex"] }),
];

const GROUPS = [
  { label: "Channels", ids: ["channel-http"] },
  { label: "Auth providers", ids: ["auth-oidc", "auth-static"] },
  { label: "Directories", ids: ["directory-static", "zitadel-directory"] },
  { label: "Memory and context", ids: ["memory"] },
  { label: "Stores", ids: ["store-qdrant"] },
];

const KEY = { down: "\x1b[B", up: "\x1b[A", space: " ", enter: "\r", ctrlC: "\x03" };

/** Runs the prompt, sending `keys` one at a time; the result and everything it wrote. */
async function run(keys: string[], fixed: string[] = []) {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk) => (written += String(chunk)));
  const selection = createSelection(CATALOG, { fixed });
  const result = pickPackages({ message: "Packages to add", selection, groups: GROUPS, input, output });
  const screens: string[] = [];
  for (const key of keys) {
    await new Promise((r) => setTimeout(r, 5));
    screens.push(written);
    input.write(key);
  }
  return { value: await result, written, screens, selection };
}

/** The text without colours and cursor movements. */
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

describe("pickPackages", () => {
  test("Enter with nothing ticked adds nothing", async () => {
    expect((await run([KEY.enter])).value).toEqual([]);
  });

  test("the cursor walks the packages, not the groups' titles; Space ticks the one it's on", async () => {
    const { value } = await run([KEY.down, KEY.down, KEY.space, KEY.enter]);
    expect(value).toEqual(["auth-static"]);
  });

  test("shows the groups and the packages", async () => {
    const out = plain((await run([KEY.enter])).screens[0]!);
    for (const text of ["Packages to add", "Channels", "channel-http", "Auth providers", "auth-oidc", "Stores", "store-qdrant"]) {
      expect(out).toContain(text);
    }
  });

  test("what a package needs comes along, saying for whom", async () => {
    const memory = [KEY.down, KEY.down, KEY.down, KEY.down, KEY.down];
    const { value, screens } = await run([...memory, KEY.space, KEY.enter]);
    expect(value).toEqual(["memory", "store-qdrant"]);
    expect(plain(screens.at(-1)!)).toContain("store-qdrant (needed by memory)");
  });

  test("a package another one needs can't go, and the list says why", async () => {
    const memory = [KEY.down, KEY.down, KEY.down, KEY.down, KEY.down];
    const { value, screens } = await run([...memory, KEY.space, KEY.down, KEY.space, KEY.enter]);
    expect(value).toEqual(["memory", "store-qdrant"]);
    expect(plain(screens.at(-1)!)).toContain("store-qdrant can't go: needed by memory");
  });

  test("a held capability shows the other providers out, and ticking one says why it can't", async () => {
    const { value, screens } = await run([KEY.down, KEY.down, KEY.down, KEY.space, KEY.down, KEY.space, KEY.enter]);
    expect(value).toEqual(["directory-static"]);
    const last = plain(screens.at(-1)!);
    expect(last).toContain("zitadel-directory (directory-static has directory)");
    expect(last).toContain("zitadel-directory can't be added: directory-static already provides directory");
  });

  test("Enter waits while a need has no provider picked, then goes once one is", async () => {
    const { value, screens } = await run([KEY.space, KEY.enter, KEY.down, KEY.space, KEY.enter]);
    expect(value).toEqual(["channel-http", "auth-oidc"]);
    expect(plain(screens[2]!)).toContain("channel-http needs auth: pick one of auth-oidc, auth-static");
  });

  test("a template's packages aren't in the list", async () => {
    const { value, screens } = await run([KEY.enter], ["channel-http", "auth-static"]);
    expect(value).toEqual([]);
    expect(plain(screens[0]!)).not.toContain("channel-http");
    expect(plain(screens[0]!)).toContain("auth-oidc");
  });

  test("Ctrl+C cancels", async () => {
    expect(isCancel((await run([KEY.ctrlC])).value)).toBe(true);
  });
});
