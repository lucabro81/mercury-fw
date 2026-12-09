# Bitbucket

Lets a [Mercury](https://github.com/lucabro81/mercury-fw) agent list and read Bitbucket pull requests through the `bitbucket` command-line tool. Nothing it runs changes Bitbucket. The package downloads the tool when it installs, at an exact version, so every app runs the one the plugin was tested with.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/plugin-bitbucket/).

## Contents

- [Adding it](#adding-it)
- [Logins](#logins)
- [In production](#in-production)

## Adding it

`mfw create --packages plugin-bitbucket` sets it up. By hand, `bun add @mercury-fw/plugin-bitbucket`, list it in `trustedDependencies` in the app's `package.json` (Bun runs a package's install script only when it's trusted, and that script downloads the tool), and declare it:

```ts title="mercury.config.ts"
import { bitbucketPlugin } from "@mercury-fw/plugin-bitbucket";

plugins: [bitbucketPlugin],
```

This version is written for version 7 of the plugin contract and needs the framework at 0.75 or later: an older core skips it, and the log says why.

## Logins

The plugin acts as the person (`actsAs: "person"`): every command runs with the Bitbucket account of whoever the agent is talking to. In the terminal (`mfw repl`) there's no person, and commands run as the workspace's **OAuth consumer** (an app registered in Bitbucket).

The tool keeps every login under `~/.config/bitbucket-cli` (one folder per person, next to the consumer's), and the plugin declares that folder in its `package.json` (`mercury.cliCredentials`) with the commands that set it up. Two consumers are set up once, in the app's container, pasting each one's key and secret when the tool asks (the [bitbucket tool's README](https://github.com/lucabro81/CLI-monorepo/tree/main/crates/bitbucket) has the steps on Bitbucket's side):

- the consumer the terminal runs as;
- the consumer people log in through, with `<HTTP_SURFACE_PUBLIC_URL>/login/callback` among its callback addresses: the agent's login link names that one, so the workspace can keep others (a local one, say).

A consumer is added in the workspace's **Settings → OAuth consumers → Add consumer**, which gives its key and secret: Atlassian's guide is [Use OAuth on Bitbucket Cloud](https://support.atlassian.com/bitbucket-cloud/docs/use-oauth-on-bitbucket-cloud/).

```bash
mfw credentials setup @mercury-fw/plugin-bitbucket
mfw credentials setup @mercury-fw/plugin-bitbucket --user-app
mfw credentials check @mercury-fw/plugin-bitbucket
```

People log in on their own: the first time someone asks for something in Bitbucket, the agent tells them they need to log in, and the channel shows them the link ([the HTTP channel](../../channels/channel-http), with `HTTP_SURFACE_PUBLIC_URL`). The agent never falls back to the terminal's consumer for them.

## In production

- **The logins** live on the app's credentials volume (`cli-credentials` in the compose file `mfw create` writes), so they survive a new image: back it up, and run `mfw credentials setup` once on the server, not only on your machine.
- **People's logins** need the HTTP channel reachable at `HTTP_SURFACE_PUBLIC_URL`, the address registered among the consumer's callbacks.
- **The image** is built for the server's platform: the tool the package downloads is a binary for the machine it installs on (`docker buildx build --platform linux/amd64` when you build on an ARM Mac for an x86 server).
- The container reaches `api.bitbucket.org` and `bitbucket.org` over HTTPS.
