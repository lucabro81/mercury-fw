# Jira

Lets a [Mercury](https://github.com/lucabro81/mercury-fw) agent work on Jira through the `jira` command-line tool: search issues with JQL (Jira's query language), read an issue and its transitions, find people and projects, create issues, move and assign them, and comment, mentions included. Deleting an issue waits for the person's [confirmation](https://lucabro81.github.io/mercury-fw/concepts/confirmations/). The package downloads the tool when it installs, at an exact version, so every app runs the one the plugin was tested with.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/plugin-jira/).

## Contents

- [Adding it](#adding-it)
- [Logins](#logins)
- [In production](#in-production)

## Adding it

`mfw create --packages plugin-jira` sets it up, and so does the `jira-assistant` template. By hand:

1. `bun add @mercury-fw/plugin-jira`, and list it in `trustedDependencies` in the app's `package.json`: Bun runs a package's install script only when it's trusted, and that script downloads the tool.
2. Declare it, wrapped in the [formatter](../../formatters/formatter) so search results read the way you want. The plugin hands them over as a typed list (`JiraDisplays["issue-list"]`: key, summary, status, url):

   ```ts title="mercury.config.ts"
   import { formatterPlugin, formatter } from "@mercury-fw/formatter";
   import { jiraPlugin, type JiraDisplays } from "@mercury-fw/plugin-jira";

   plugins: [
     formatterPlugin(
       jiraPlugin,
       formatter<JiraDisplays>({
         "issue-list": {
           item: (issue) => `${issue.key} ${issue.status ? `[${issue.status}] ` : ""}${issue.summary}\n${issue.url}`,
           empty: (t) => t("app.jira.no-issues"),
         },
       }),
     ),
   ],
   ```

   `app.jira.no-issues` is the app's own text: `{ "app.jira.no-issues": "No matching issues." }` in `locales/en.json`, translated in its other [language files](https://lucabro81.github.io/mercury-fw/concepts/languages/). A plain string, `empty: "No matching issues."`, works too.

3. Set `JIRA_SITE_URL` (`https://<site>.atlassian.net`) in `.env`, the site the issue links point to. Without it the plugin doesn't load, and the log says so.

This version is written for version 7 of the plugin contract and needs the framework at 0.75 or later: an older core skips it, and the log says why.

## Logins

The plugin acts as the person (`actsAs: "person"`): every command runs with the Jira account of whoever the agent is talking to, so they see and change exactly what their account can, and `currentUser()` in JQL is them. In the terminal (`mfw repl`) there's no person, and commands run as a Jira **service account**.

The tool keeps every login under `~/.config/jira-cli` (one folder per person, next to the service account's), and the plugin declares that folder in its `package.json` (`mercury.cliCredentials`) with the commands that set it up. Two things are set up once, on Atlassian's side and then in the app's container, pasting each credential's client id and secret when the tool asks (the [jira tool's README](https://github.com/lucabro81/CLI-monorepo/tree/main/crates/jira#setup) has the steps on Atlassian's side):

- the **service account**, created by an organization admin in admin.atlassian.com (Directory → Service accounts, an OAuth 2.0 credential with the `read:jira-work`, `read:jira-user`, `write:jira-work` scopes; Atlassian's guide: [Create OAuth 2.0 credential for service accounts](https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/)), which the terminal runs as;
- the **app people log in through**, created on developer.atlassian.com (Resource-level, the same scopes, sharing enabled under Distribution), with `<HTTP_SURFACE_PUBLIC_URL>/login/callback` among its callback addresses; Atlassian's guide: [OAuth 2.0 (3LO) apps](https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/).

```bash
mfw credentials setup @mercury-fw/plugin-jira
mfw credentials setup @mercury-fw/plugin-jira --user-app
mfw credentials check @mercury-fw/plugin-jira
```

People log in on their own: the first time someone asks for something in Jira, the agent tells them they need to log in, and the channel shows them the link ([the HTTP channel](../../channels/channel-http), with `HTTP_SURFACE_PUBLIC_URL`). After the consent they're sent back to the agent and ask again; the agent never falls back to the service account for them.

## In production

- **The logins** live on the app's credentials volume (`cli-credentials` in the compose file `mfw create` writes), so they survive a new image: back it up, and run `mfw credentials setup` once on the server, not only on your machine.
- **People's logins** need the HTTP channel reachable at `HTTP_SURFACE_PUBLIC_URL`, the address registered among the 3LO app's callbacks.
- **The image** is built for the server's platform: the tool the package downloads is a binary for the machine it installs on (`docker buildx build --platform linux/amd64` when you build on an ARM Mac for an x86 server).
- The container reaches `api.atlassian.com` and the Jira site over HTTPS.
