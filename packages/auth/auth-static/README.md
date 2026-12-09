# Static auth

Tells a [Mercury](https://github.com/lucabro81/mercury-fw) agent who is calling its HTTP channel, from a fixed map of tokens to users. It's for callers that aren't people logging in. The usual one is a service in front of the agent: it authenticates its own users, and calls the agent with a token of its own, an API key. The other is testing: two tokens are two users, and you can check that one doesn't see the other's things. For people logging in there's [OpenID Connect auth](../auth-oidc).

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/auth-static/).

## Contents

- [Adding it](#adding-it)
- [Commands](#commands)
- [How a token is checked](#how-a-token-is-checked)
- [Changing a token](#changing-a-token)
- [In production](#in-production)

## Adding it

The `minimal` and `conversational` templates have it; `mfw create --packages auth-static` adds it to another. By hand:

```bash
bun add @mercury-fw/auth-static
```

```ts title="mercury.config.ts"
import { staticAuth } from "@mercury-fw/auth-static";

auth: staticAuth,
```

Then a token for each caller, made with the provider's own command (see [Commands](#commands)), whose line goes in `AUTH_STATIC_TOKENS` in `.env`:

```bash title=".env"
AUTH_STATIC_TOKENS={"sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08": {"id":"billing","displayName":"Billing"}}
```

A caller sending `Authorization: Bearer <the token>` is `static:billing`; anything else is refused. Several callers are several entries in the same JSON object, and `displayName` is optional.

The provider says who is calling, nothing more: roles come from the directory the app declares ([the static directory](../../directories/directory-static) for a fixed list), and a map that still carries `roles` stops the provider from loading.

## Commands

`mfw auth-static new-token <id> [--display-name <name>]` makes a token for a caller, from the app's folder, on your machine:

```bash
bunx mfw auth-static new-token billing --display-name Billing
```

It prints a random token (43 characters) for the caller, once, and the line to add to `AUTH_STATIC_TOKENS`. The line holds the token's SHA-256, a fingerprint of it that can't be turned back into the token, so the env file never holds the secret. The command writes nothing: the env file stays yours.

## How a token is checked

A key of `AUTH_STATIC_TOKENS` is either `sha256:` followed by the token's SHA-256 in hex (64 characters, what the command prints) or the token itself, at least 32 characters long; both forms can sit in one map. A shorter token stops the provider, and the log names the user whose token it is.

Tokens are compared by their digests in constant time, and a token never shows up in a log or an error message. A missing or malformed `AUTH_STATIC_TOKENS` stops the provider, and the HTTP channel doesn't start: a broken configuration closes the channel, it never opens it.

## Changing a token

The map takes several tokens for the same user, so a token changes without a gap: add the new one's line, run `bunx mfw start` (it restarts the app with the new `.env`), move the caller to the new token, then remove the old line and run `bunx mfw start` again.

## In production

When a service in front is the only one calling, nobody should reach the agent but that service. The HTTP channel serves plain HTTP, so the token travels in clear: keep the two on a private network (the same Docker network, with the agent's port not published) or put a proxy with HTTPS in between.

Without a [directory](https://lucabro81.github.io/mercury-fw/concepts/people/), everyone the provider recognizes is let in, so the service needs nothing more. With a directory, list it there (`static:billing` with its roles) or let unknown callers in with `access.unknown: "allow"`.

The tokens live in the env file, never in `mercury.config.ts` or the image.
