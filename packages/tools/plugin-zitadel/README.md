# ZITADEL

[ZITADEL](https://zitadel.com) is a service that manages users and logins, and this package lets a [Mercury](https://github.com/lucabro81/mercury-fw) agent use it in two separate ways: as a tool, to read users, roles, organizations and projects, and as the agent's directory, deciding who the people talking to it are and what they may do.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/plugin-zitadel/).

## Contents

- [Adding it](#adding-it)
- [Logins](#logins)
- [As the directory](#as-the-directory)
- [In production](#in-production)

## Adding it

`mfw create --packages plugin-zitadel` sets up the tool, `--packages zitadel-directory` the directory. By hand, `bun add @mercury-fw/plugin-zitadel` and list it in `trustedDependencies` in the app's `package.json` (Bun runs a package's install script only when it's trusted, and that script downloads the `zitadel` command-line tool, at an exact version).

As a tool, the agent reads users (searched by email or username, or read by id), their project roles and the accounts they sign in with, organizations and projects. Nothing it runs changes ZITADEL.

```ts title="mercury.config.ts"
import { zitadelPlugin } from "@mercury-fw/plugin-zitadel";

plugins: [zitadelPlugin],
```

As the directory, see [As the directory](#as-the-directory). The two are independent: an app can have either one, or both.

This version is written for version 7 of the plugin contract and needs the framework at 0.75 or later: an older core skips it, and the log says why.

## Logins

The tool acts as the person (`actsAs: "person"`): every command runs with the ZITADEL account of whoever the agent is talking to, so ZITADEL decides what they can read. In the terminal (`mfw repl`) there's no person, and commands run as a ZITADEL **service user**.

The tool keeps every login under `~/.config/zitadel-cli` (one folder per person, next to the service user's), and the plugin declares that folder in its `package.json` (`mercury.cliCredentials`) with the commands that set it up. Two things are set up once, in the app's container, answering what the tool asks (the [zitadel tool's README](https://github.com/lucabro81/CLI-monorepo/tree/main/crates/zitadel) has the steps on ZITADEL's side):

- the service user the terminal runs as: the tool asks for the instance's address and the service user's key JSON, pasted whole (hidden). `ORG_OWNER_VIEWER` on the organization is enough to read users, their project roles and their identity provider links;
- the Native app people log in through, with `<HTTP_SURFACE_PUBLIC_URL>/login/callback` among its redirect URIs: the tool asks for its client id.

ZITADEL's guides for both: [Private key JWT for service accounts](https://zitadel.com/docs/guides/integrate/service-accounts/private-key-jwt) (the key JSON) and [Applications](https://zitadel.com/docs/guides/manage/console/applications) (the Native app).

```bash
mfw credentials setup @mercury-fw/plugin-zitadel
mfw credentials setup @mercury-fw/plugin-zitadel --user-app
mfw credentials check @mercury-fw/plugin-zitadel
```

People log in on their own: the first time someone asks for something in ZITADEL, the agent tells them they need to log in, and the channel shows them the link ([the HTTP channel](../../channels/channel-http), with `HTTP_SURFACE_PUBLIC_URL`). The agent never falls back to the service user for them.

## As the directory

`zitadelDirectory` makes ZITADEL decide who the people talking to the agent are and their roles, from a ZITADEL project's roles. Declare it next to [OpenID Connect auth](../../auth/auth-oidc) pointing at the same ZITADEL:

```ts title="mercury.config.ts"
import { zitadelDirectory } from "@mercury-fw/plugin-zitadel";
import { oidcAuth } from "@mercury-fw/auth-oidc";

auth: oidcAuth,
directory: zitadelDirectory,
```

Its variables:

- `ZITADEL_PROJECT_ID`, required: the project whose roles count (`zitadel project list --select projects.projectId,projects.name` lists them);
- `ZITADEL_GOOGLE_IDP_ID`: the id ZITADEL gives its Google login; `zitadel user idp-links <your user id> --select result.idpId,result.idpName` shows it for someone who signed in with Google. Without it, nobody is recognised from Google Chat;
- `ZITADEL_AUTH_PROVIDER`: the auth provider whose tokens come from this ZITADEL, when the agent accepts several issuers, `oidc-<name>` for `createOidcAuth({ name })` (`oidc`, the unnamed one, when unset). Another provider's people aren't looked up here.

It calls the tool from code, never through the model, as the service user set up above, which only needs `ORG_OWNER_VIEWER` for this. Someone calling the HTTP channel with a token from this ZITADEL's auth provider is the ZITADEL user the token's subject names: unknown (and refused, the agent being closed) when ZITADEL doesn't find them or they aren't active, otherwise known with the role keys of their active role assignments on the project. Their email is passed on only when ZITADEL verified it, and their key is `zitadel:<user id>`.

The roles that mean something to Mercury are `mercury.act-as-self` (make the agent act with its own identity, on every plugin) and `mercury.act-as-self.<plugin>` (on one), and `mercury.context-admin` (change the agent's [context](https://lucabro81.github.io/mercury-fw/concepts/context/) while it runs); create them as roles of the project and assign them to people in ZITADEL's console (the user's **Role Assignments**). Any other role is for the app's `access.plugins`. An answer is kept for five minutes, so a role taken away stops counting within that time.

A Google Chat sender is the ZITADEL user with the sender's email, as long as exactly one user has it (an inactive duplicate is enough to leave them unknown), active, verified, and that user's links to the Google identity provider (`ZITADEL_GOOGLE_IDP_ID`) include the sender's own Google account (Chat's `users/<id>` is the id ZITADEL stores for a Google link). The email alone is only the sender saying who they are; the link is ZITADEL confirming it's the same Google account. This needs Google set up as an identity provider in ZITADEL, and people having signed in through it at least once. Anyone else on Chat is unknown to this directory, and can link their Chat account to the one the agent knows with a code (see the HTTP channel's `POST /link`).

Identities from other channels aren't resolved by this directory.

## In production

- **The logins** live on the app's credentials volume (`cli-credentials` in the compose file `mfw create` writes), so they survive a new image: back it up, and run `mfw credentials setup` once on the server. The directory needs the service user's login too, even in an app without the tool.
- **People's logins** need the HTTP channel reachable at `HTTP_SURFACE_PUBLIC_URL`, the address registered among the Native app's redirect URIs.
- **The image** is built for the server's platform: the tool the package downloads is a binary for the machine it installs on (`docker buildx build --platform linux/amd64` when you build on an ARM Mac for an x86 server).
- The container reaches the ZITADEL instance over HTTPS.
