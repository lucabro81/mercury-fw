# OpenID Connect auth

Tells a [Mercury](https://github.com/lucabro81/mercury-fw) agent who is calling its HTTP channel, from a token a login service signed. **OpenID Connect** is the standard most login services speak (ZITADEL, Google, Keycloak and the rest): a person signs in there, the service gives your chat interface a signed **token**, and the interface sends it with every request (`Authorization: Bearer <token>`). This provider checks that token and turns it into the caller's identity, `oidc:<their id at the service>`; anything else is refused. Which service is only configuration.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/auth-oidc/).

## Contents

- [Adding it](#adding-it)
- [What it checks](#what-it-checks)
- [Several login services](#several-login-services)
- [In production](#in-production)

## Adding it

The `complete` template has it, and so do the templates built on it; `mfw create --packages auth-oidc` adds it to another. By hand:

```bash
bun add @mercury-fw/auth-oidc
```

```ts title="mercury.config.ts"
import { oidcAuth } from "@mercury-fw/auth-oidc";

auth: oidcAuth,
```

Then two variables in `.env`:

- `OIDC_ISSUER`, the login service's address exactly as tokens carry it in `iss` (`https://<instance>.zitadel.cloud`, `https://accounts.google.com`);
- `OIDC_AUDIENCE`, the client id your interface is registered with there, which tokens carry in `aud`, so a token the same service made for another application is refused.

Without either one the provider doesn't load, and the channels that need it (HTTP) don't start: the log says why.

The provider says who someone is, not what they may do. Roles aren't read from the token (which claim carries them depends on the service): they come from the [directory](https://lucabro81.github.io/mercury-fw/concepts/people/).

## What it checks

The provider finds the service's keys through its discovery document (`<issuer>/.well-known/openid-configuration`, fetched on the first request and kept), then checks the token's signature, `iss`, `aud` and expiry (a token without `exp` is refused). A valid token becomes the caller:

```ts
{ id: sub, provider: "oidc", displayName: name ?? preferred_username ?? email, claims }
```

When the service can't be reached, or its discovery doesn't answer within 5 seconds, requests are refused and the reason is logged; discovery is tried again on the next request.

## Several login services

One provider serves one service. To accept people from more than one (Google and the company's own, say), give every service after the first a provider of its own, with a name, and list them all in `auth`:

```ts title="mercury.config.ts"
import { createOidcAuth, oidcAuth } from "@mercury-fw/auth-oidc";

auth: [oidcAuth, createOidcAuth({ name: "company" })],
```

A named provider reads `OIDC_<NAME>_ISSUER` and `OIDC_<NAME>_AUDIENCE`, the name upper-cased with `-` as `_` (`OIDC_COMPANY_ISSUER` here), and its people have `provider: "oidc-<name>"`. A name is lowercase letters, digits and single hyphens.

The providers are tried in the order listed, and the first that accepts the token decides who the caller is; one that fails to load is left out, and the others still work. Put the one most people sign in with first: a token for a later provider goes through the earlier ones, and an earlier service that's down makes it wait up to 5 seconds for that service's discovery.

Each provider's people are its own: someone signing in through both services is two people to Mercury, with two private areas, unless the directory or a [link](https://lucabro81.github.io/mercury-fw/concepts/people/) joins them.

## In production

- The container has to reach the login service, over HTTPS: on the first request it fetches the discovery document and the keys from there.
- The callers' tokens travel in a header, so the HTTP channel goes behind HTTPS (see the [HTTP channel](../../channels/channel-http)).
- Nothing to keep on a volume: the keys are fetched again after a restart.
