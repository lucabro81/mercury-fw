/**
 * `mfw auth-static new-token`, the provider's own command (`mercury.commands`
 * in its package.json, run on the host): what it prints, and that what it
 * prints is a token `staticAuth` accepts once its line is in
 * `AUTH_STATIC_TOKENS`.
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { staticAuth } from "./index.ts";
import { runTokenCli } from "./token-cli.ts";

/** Runs the CLI on `argv`, collecting what it prints. */
async function run(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runTokenCli(argv, { out: (l) => out.push(l), err: (l) => err.push(l) });
  return { code, out, err };
}

/** The token and the env line in what `new-token` printed. */
function printed(out: string[]): { token: string; line: string } {
  expect(out).toHaveLength(4);
  return { token: out[1]!, line: out[3]! };
}

describe("mfw auth-static new-token", () => {
  test("prints a new token and its line for AUTH_STATIC_TOKENS, by digest", async () => {
    const { code, out, err } = await run("new-token", "svc");
    expect(code).toBe(0);
    expect(err).toEqual([]);
    const { token, line } = printed(out);
    expect(out[0]).toBe("Token for svc (give it to the calling service, it isn't shown again):");
    expect(out[2]).toBe("Add to AUTH_STATIC_TOKENS in the app's env file:");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hex = createHash("sha256").update(token).digest("hex");
    expect(line).toBe(`"sha256:${hex}": {"id":"svc"}`);
  });

  test("puts --display-name in the user", async () => {
    const { line } = printed((await run("new-token", "svc", "--display-name", "Billing")).out);
    expect(line).toEndWith(`: {"id":"svc","displayName":"Billing"}`);
  });

  test("makes a different token every time", async () => {
    const a = printed((await run("new-token", "svc")).out).token;
    const b = printed((await run("new-token", "svc")).out).token;
    expect(a).not.toBe(b);
  });

  test("the printed line, in AUTH_STATIC_TOKENS, makes staticAuth accept the printed token", async () => {
    const { token, line } = printed((await run("new-token", "svc", "--display-name", "Billing")).out);
    const authenticate = staticAuth.build({ env: { AUTH_STATIC_TOKENS: `{${line}}` }, log: () => {} });
    const request = new Request("http://mercury/turn", { headers: { authorization: `Bearer ${token}` } });
    expect(await authenticate(request)).toEqual({ id: "svc", provider: "static", displayName: "Billing" });
  });

  test("refuses a missing or empty id, printing no token", async () => {
    const missing = await run("new-token");
    expect(missing.code).toBe(1);
    expect(missing.out).toEqual([]);
    expect(missing.err.join("\n")).toContain("missing required argument 'id'");

    const empty = await run("new-token", "");
    expect(empty.code).toBe(1);
    expect(empty.out).toEqual([]);
    expect(empty.err).toEqual(["The id can't be empty."]);

    const blank = await run("new-token", "  ");
    expect(blank.code).toBe(1);
    expect(blank.out).toEqual([]);
    expect(blank.err).toEqual(["The id can't be empty."]);
  });

  test("answers --help at every level with exit 0", async () => {
    const top = await run("--help");
    expect(top.code).toBe(0);
    expect(top.out.join("\n")).toContain("new-token");
    const sub = await run("new-token", "--help");
    expect(sub.code).toBe(0);
    expect(sub.out.join("\n")).toContain("--display-name <name>");
  });
});
