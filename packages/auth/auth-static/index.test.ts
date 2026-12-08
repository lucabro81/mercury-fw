import { createHash } from "node:crypto";
import { describe, expect, it } from "bun:test";
import { AUTH_API_VERSION } from "@mercury-fw/channel-types";
import { staticAuth } from "./index.ts";

/** Tokens of the minimum length, 32 characters. */
const ALICE = "alice-token-00000000000000000000";
const BOB = "bob-token-0000000000000000000000";

const TOKENS = JSON.stringify({
  [ALICE]: { id: "alice", displayName: "Alice" },
  [BOB]: { id: "bob" },
});

/** `token`'s key in digest form, `sha256:<hex>`. */
function digestKey(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

/** Builds the provider from `tokens` as the env value. */
function build(tokens: string | undefined) {
  return staticAuth.build({ env: { AUTH_STATIC_TOKENS: tokens }, log: () => {} });
}

/** A request carrying `authorization`, when given. */
function request(authorization?: string): Request {
  return new Request("http://mercury/turn", { headers: authorization === undefined ? {} : { authorization } });
}

describe("staticAuth", () => {
  it("declares the auth contract it was written for, as a literal", () => {
    expect(staticAuth.apiVersion).toBe(AUTH_API_VERSION);
    expect(staticAuth.name).toBe("static");
  });

  it("maps a known bearer token onto its principal, vouched for by static", async () => {
    const authenticate = build(TOKENS);
    expect(await authenticate(request(`Bearer ${ALICE}`))).toEqual({
      id: "alice",
      provider: "static",
      displayName: "Alice",
    });
    expect(await authenticate(request(`Bearer ${BOB}`))).toEqual({ id: "bob", provider: "static" });
  });

  it("accepts the scheme in any case, as HTTP auth schemes are case-insensitive", async () => {
    expect(await build(TOKENS)(request(`bearer ${BOB}`))).toEqual({ id: "bob", provider: "static" });
  });

  it("refuses an unknown token, a missing header, another scheme, an empty token", async () => {
    const authenticate = build(TOKENS);
    expect(await authenticate(request("Bearer carol-token-0000000000000000000"))).toBeNull();
    expect(await authenticate(request(`Bearer ${ALICE.slice(0, -1)}`))).toBeNull();
    expect(await authenticate(request())).toBeNull();
    expect(await authenticate(request(`Basic ${ALICE}`))).toBeNull();
    expect(await authenticate(request("Bearer "))).toBeNull();
    expect(await authenticate(request(ALICE))).toBeNull();
  });

  it("doesn't let a token match an inherited object key", async () => {
    expect(await build(TOKENS)(request("Bearer constructor"))).toBeNull();
  });

  it("throws on a missing, malformed or empty token map, so the channel stays closed", () => {
    expect(() => build(undefined)).toThrow("AUTH_STATIC_TOKENS is missing");
    expect(() => build("")).toThrow("AUTH_STATIC_TOKENS is missing");
    expect(() => build("not json")).toThrow("AUTH_STATIC_TOKENS isn't valid JSON");
    expect(() => build("[]")).toThrow("AUTH_STATIC_TOKENS must be an object from token to user");
    expect(() => build("{}")).toThrow("AUTH_STATIC_TOKENS declares no token");
  });

  it("throws on an entry without an id, or with a malformed field", () => {
    expect(() => build(JSON.stringify({ t: {} }))).toThrow('AUTH_STATIC_TOKENS: the user of a token has no "id"');
    expect(() => build(JSON.stringify({ t: { id: "" } }))).toThrow('AUTH_STATIC_TOKENS: the user of a token has no "id"');
    expect(() => build(JSON.stringify({ t: { id: "a", displayName: 3 } }))).toThrow(
      'AUTH_STATIC_TOKENS: user "a" has a "displayName" that isn\'t a string',
    );

    expect(() => build(JSON.stringify({ "": { id: "a" } }))).toThrow("AUTH_STATIC_TOKENS declares an empty token");
  });

  // #150: roles come from the directory now. A token map still carrying them
  // would otherwise look like it grants something it no longer does.
  it("refuses roles on a token's user, pointing at the directory", () => {
    expect(() => build(JSON.stringify({ t: { id: "a", roles: ["admin"] } }))).toThrow(
      'AUTH_STATIC_TOKENS: user "a" has "roles", which the auth provider no longer carries: declare them in the directory (e.g. @mercury-fw/directory-static)',
    );
  });

  it("refuses a token shorter than 32 characters, naming its user and not the token", () => {
    const short = "x".repeat(31);
    let message = "";
    try {
      build(JSON.stringify({ [ALICE]: { id: "alice" }, [short]: { id: "billing" } }));
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toBe(
      'AUTH_STATIC_TOKENS: the token of user "billing" is shorter than 32 characters: make one with mfw auth-static new-token',
    );
    expect(message).not.toContain(short);
  });

  it("accepts a token of exactly 32 characters", async () => {
    const token = "y".repeat(32);
    expect(await build(JSON.stringify({ [token]: { id: "svc" } }))(request(`Bearer ${token}`))).toEqual({
      id: "svc",
      provider: "static",
    });
  });

  it("takes a key in digest form, sha256:<hex>, so the env holds no token", async () => {
    const svc = "service-token-000000000000000000";
    const authenticate = build(JSON.stringify({ [digestKey(svc)]: { id: "svc", displayName: "Billing" } }));
    expect(await authenticate(request(`Bearer ${svc}`))).toEqual({ id: "svc", provider: "static", displayName: "Billing" });
    expect(await authenticate(request(`Bearer ${ALICE}`))).toBeNull();
    // The digest itself isn't a token: sending it gets nothing.
    expect(await authenticate(request(`Bearer ${digestKey(svc)}`))).toBeNull();
  });

  it("doesn't apply the length rule to a digest key", async () => {
    expect(await build(JSON.stringify({ [digestKey("abc")]: { id: "old" } }))(request("Bearer abc"))).toEqual({
      id: "old",
      provider: "static",
    });
  });

  it("accepts a digest in uppercase hex", async () => {
    const key = `sha256:${digestKey(BOB).slice("sha256:".length).toUpperCase()}`;
    expect(await build(JSON.stringify({ [key]: { id: "bob" } }))(request(`Bearer ${BOB}`))).toEqual({
      id: "bob",
      provider: "static",
    });
  });

  it("takes digest keys and tokens in one map", async () => {
    const authenticate = build(JSON.stringify({ [digestKey(BOB)]: { id: "bob" }, [ALICE]: { id: "alice" } }));
    expect(await authenticate(request(`Bearer ${BOB}`))).toEqual({ id: "bob", provider: "static" });
    expect(await authenticate(request(`Bearer ${ALICE}`))).toEqual({ id: "alice", provider: "static" });
  });

  it("refuses a digest that isn't 64 hex characters, naming its user", () => {
    const expected = 'AUTH_STATIC_TOKENS: the key of user "svc" starts with sha256: but isn\'t followed by 64 hex characters';
    expect(() => build(JSON.stringify({ [digestKey(BOB).slice(0, -1)]: { id: "svc" } }))).toThrow(expected);
    expect(() => build(JSON.stringify({ [`${digestKey(BOB).slice(0, -1)}g`]: { id: "svc" } }))).toThrow(expected);
    expect(() => build(JSON.stringify({ [`${digestKey(BOB)}0`]: { id: "svc" } }))).toThrow(expected);
    expect(() => build(JSON.stringify({ "sha256:": { id: "svc" } }))).toThrow(expected);
  });

  it("never puts a token in an error message", () => {
    let message = "";
    try {
      build(JSON.stringify({ "secret-token": { id: "" } }));
    } catch (err) {
      message = String(err);
    }
    expect(message).toContain('no "id"');
    expect(message).not.toContain("secret-token");
  });
});
