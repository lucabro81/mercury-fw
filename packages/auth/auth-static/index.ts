/**
 * The static auth provider: a fixed map from bearer token to user, read from
 * `AUTH_STATIC_TOKENS`. For callers that aren't people logging in (a service
 * in front of the agent, with a token of its own) and for the test bed and
 * e2e tests; never a default: an app gets it only by declaring
 * `auth: staticAuth` in `mercury.config.ts`.
 *
 * `AUTH_STATIC_TOKENS` is JSON, `{"<token>": {"id": "alice", "displayName"?: "Alice"}}`:
 * who is calling, nothing more (their roles come from the directory). A key
 * is the token, at least 32 characters, or its SHA-256 as `sha256:<hex>`, so
 * the env file needn't hold the token (`mfw auth-static new-token` prints
 * both). A missing or malformed map throws in `build`, so the channel that
 * needs the provider stays closed. Tokens are compared by their SHA-256
 * digests in constant time, all of them on every request, and never appear in
 * a message.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { AuthPlugin, Principal } from "@mercury-fw/channel-types";

const ENV = "AUTH_STATIC_TOKENS";

/** The shortest token accepted: shorter ones are guessable. */
const MIN_LENGTH = 32;

/** A key holding a token's SHA-256 instead of the token. */
const DIGEST_PREFIX = "sha256:";

/** One declared token: its digest and the principal it stands for. */
type Entry = { digest: Buffer; principal: Principal };

/** SHA-256 of `token`, so every comparison runs on 32 bytes whatever the token's length. */
function digest(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

/** The token entries in `raw`, the value of `AUTH_STATIC_TOKENS`; throws naming what's wrong, never a token. */
function parseTokens(raw: string | undefined): Entry[] {
  if (raw === undefined || raw.trim() === "") throw new Error(`${ENV} is missing`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${ENV} isn't valid JSON`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${ENV} must be an object from token to user`);
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) throw new Error(`${ENV} declares no token`);

  return entries.map(([token, value]) => {
    if (token === "") throw new Error(`${ENV} declares an empty token`);
    const user = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
    if (typeof user.id !== "string" || user.id === "") throw new Error(`${ENV}: the user of a token has no "id"`);
    if (user.displayName !== undefined && typeof user.displayName !== "string") {
      throw new Error(`${ENV}: user "${user.id}" has a "displayName" that isn't a string`);
    }
    if (user.roles !== undefined) {
      throw new Error(
        `${ENV}: user "${user.id}" has "roles", which the auth provider no longer carries: declare them in the directory (e.g. @mercury-fw/directory-static)`,
      );
    }
    const principal: Principal = { id: user.id, provider: "static" };
    if (user.displayName !== undefined) principal.displayName = user.displayName;
    if (token.startsWith(DIGEST_PREFIX)) {
      const hex = token.slice(DIGEST_PREFIX.length);
      if (!/^[0-9a-f]{64}$/i.test(hex)) {
        throw new Error(`${ENV}: the key of user "${user.id}" starts with ${DIGEST_PREFIX} but isn't followed by 64 hex characters`);
      }
      return { digest: Buffer.from(hex, "hex"), principal };
    }
    if (token.length < MIN_LENGTH) {
      throw new Error(
        `${ENV}: the token of user "${user.id}" is shorter than ${MIN_LENGTH} characters: make one with mfw auth-static new-token`,
      );
    }
    return { digest: digest(token), principal };
  });
}

/** The token in a `Bearer` authorization header, or `null` without one. */
function bearerToken(req: Request): string | null {
  const match = /^Bearer +(\S+)\s*$/i.exec(req.headers.get("authorization") ?? "");
  return match ? match[1]! : null;
}

export const staticAuth: AuthPlugin = {
  // The contract this provider is written for, as a literal: importing
  // AUTH_API_VERSION would report whichever contract is installed.
  apiVersion: 1,
  name: "static",
  build: (ctx) => {
    const entries = parseTokens(ctx.env[ENV]);
    return async (req) => {
      const token = bearerToken(req);
      if (token === null) return null;
      const given = digest(token);
      let found: Principal | null = null;
      // Compare against every entry, so the time taken doesn't say which one matched.
      for (const entry of entries) {
        if (timingSafeEqual(entry.digest, given)) found = entry.principal;
      }
      return found === null ? null : { ...found };
    };
  },
};
