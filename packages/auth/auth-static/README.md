# @mercury-fw/auth-static

Tells a [Mercury](https://github.com/lucabro81/mercury-fw) agent who is calling through a fixed map from bearer token to user. It's for callers that aren't people logging in: a service in front of the agent that authenticates its own users and calls the agent's HTTP channel with a token of its own, and the test bed and e2e tests (two tokens, two users, and you can check that one doesn't see the other's things). For people logging in there's [`@mercury-fw/auth-oidc`](../auth-oidc).

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/auth-static/).

## Contents

- [Setup](#setup)
- [Tokens](#tokens)
- [Rotating a token](#rotating-a-token)
- [Behind a service](#behind-a-service)

## Setup

```bash
bun add @mercury-fw/auth-static
```

```ts
import { staticAuth } from "@mercury-fw/auth-static";

auth: staticAuth,
```

| Variable | |
|---|---|
| `AUTH_STATIC_TOKENS` | Required. JSON from token to user: `{"<token>": {"id": "billing", "displayName": "Billing"}}`, where `displayName` is optional and the key is either the token or its SHA-256 (`sha256:<hex>`). |

A caller sends `Authorization: Bearer <token>`; a known token becomes the principal `{ id, provider: "static", displayName? }`, anything else is refused. It says who is calling, nothing more: their roles come from the directory the app declares ([`@mercury-fw/directory-static`](../../directories/directory-static) for a fixed list), and a token map that still carries `roles` stops the provider from loading. A missing or malformed `AUTH_STATIC_TOKENS` stops the provider from loading, and the channels that need it (HTTP) don't start: a broken config closes the surface, it never opens it.

## Tokens

Make one with the provider's own command, from the app's folder:

```bash
bunx mfw auth-static new-token billing --display-name Billing
```

It prints a random token (43 characters) for the caller, once, and the line to add to `AUTH_STATIC_TOKENS`, which holds the token's SHA-256 rather than the token, so the env file never holds the secret:

```text
"sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08": {"id":"billing","displayName":"Billing"}
```

A key is either a token or `sha256:` followed by the token's SHA-256 in hex (64 characters); both forms can sit in one map. A token written as it is must be at least 32 characters long: a shorter one stops the provider, naming the user whose token it is. Tokens are compared by their digests in constant time, and a token never shows up in a log or an error message; they live in the env file, never in `mercury.config.ts`.

## Rotating a token

The map takes several tokens for the same user, so a token changes without a gap: add the new one's line, restart the app (`mfw start`), move the caller to the new token, then remove the old line and restart again.

## Behind a service

The usual production shape is an agent nobody reaches directly: a service in front authenticates its own users and calls the agent's HTTP channel with its token. The channel serves plain HTTP, so the token travels in clear unless the two talk over a private network (the same Docker network, a port that isn't published) or through a proxy with TLS.

Without a directory, everyone the provider vouches for is let in, so a service needs nothing more. With a directory, list it there (`static:<id>` with its roles, in `directory-static`) or let unknown callers in with `access.unknown: "allow"`.
