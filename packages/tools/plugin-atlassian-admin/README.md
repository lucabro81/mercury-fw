# Atlassian admin

Lets a [Mercury](https://github.com/lucabro81/mercury-fw) agent look up the users of an Atlassian organization through the `atlassian-admin` command-line tool, read-only. The package downloads the tool when it installs, at an exact version, so every app runs the one the plugin was tested with.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/plugin-atlassian-admin/).

## Contents

- [Adding it](#adding-it)
- [Who can use it](#who-can-use-it)
- [In production](#in-production)

## Adding it

`mfw create --packages plugin-atlassian-admin` sets it up. By hand, `bun add @mercury-fw/plugin-atlassian-admin`, list it in `trustedDependencies` in the app's `package.json` (Bun runs a package's install script only when it's trusted, and that script downloads the tool), and declare it:

```ts title="mercury.config.ts"
import { atlassianAdminPlugin } from "@mercury-fw/plugin-atlassian-admin";

plugins: [atlassianAdminPlugin],
```

Then give the tool the organization's API key, once, in the app's container. The tool keeps it under `~/.config/atlassian-admin-cli`, and the plugin declares that folder in its `package.json` (`mercury.cliCredentials`) with the commands that set it up:

```bash
mfw credentials setup @mercury-fw/plugin-atlassian-admin
mfw credentials check @mercury-fw/plugin-atlassian-admin
```

The tool asks for the organization id and for the key, which it reads without echoing it. An organization admin creates the key in admin.atlassian.com, under **Settings → API keys**, where the organization id is shown next to it: Atlassian's guide is [Manage an organization with the admin APIs](https://support.atlassian.com/organization-administration/docs/manage-an-organization-with-the-admin-apis/).

This version is written for version 7 of the plugin contract and needs the framework at 0.75 or later: an older core skips it, and the log says why.

## Who can use it

The key belongs to the organization, the same whoever asks, and through it anyone could look up any account in the organization, profile and email included. So the plugin acts as the agent itself (`actsAs: "mercury"`), not as the person, and only someone allowed to make the agent act as itself may use it: a person holding the role `mercury.act-as-self.atlassian-admin` (or `mercury.act-as-self`, for every plugin) in the app's directory, and the terminal (`mfw repl`). Everyone else doesn't see it at all, its skill included, and every lookup made for someone is logged with who asked. See [People and roles](https://lucabro81.github.io/mercury-fw/concepts/people/).

## In production

- **The key** lives on the app's credentials volume (`cli-credentials` in the compose file `mfw create` writes): back it up, and run `mfw credentials setup` once on the server.
- **It expires** on the date picked when creating it, a year at most, and Atlassian shows it only once: set it up again before then.
- **The image** is built for the server's platform: the tool the package downloads is a binary for the machine it installs on (`docker buildx build --platform linux/amd64` when you build on an ARM Mac for an x86 server).
- The container reaches `api.atlassian.com` over HTTPS.
