# Confluence

Lets a [Mercury](https://github.com/lucabro81/mercury-fw) agent read Confluence through the `confluence` command-line tool: search pages with CQL (Confluence's query language), read a page, which the tool turns into Markdown so the model reads text instead of Confluence's own markup, list a page's children to browse a space, tell where a page sits, and read its comments. It's read-only: the tool can also create and change pages, but the plugin never lets those commands run. The package downloads the tool when it installs, at an exact version, so every app runs the one the plugin was tested with.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/plugin-confluence/).

## Contents

- [Adding it](#adding-it)
- [Logins](#logins)
- [In production](#in-production)

## Adding it

`mfw create --packages plugin-confluence` sets it up, and so does the `knowledge-base` template. By hand:

1. `bun add @mercury-fw/plugin-confluence`, and list it in `trustedDependencies` in the app's `package.json`: Bun runs a package's install script only when it's trusted, and that script downloads the tool.
2. Declare it, wrapped in the [formatter](../../formatters/formatter) so its two lists read the way you want. The plugin hands them over typed (`ConfluenceDisplays`): a search's pages (`"page-list"`: id, title, space, excerpt, url) and a page's children (`"child-pages"`: id, title, type, url):

   ```ts title="mercury.config.ts"
   import { formatterPlugin, formatter } from "@mercury-fw/formatter";
   import { confluencePlugin, type ConfluenceDisplays } from "@mercury-fw/plugin-confluence";

   plugins: [
     formatterPlugin(
       confluencePlugin,
       formatter<ConfluenceDisplays>({
         "page-list": {
           item: (page) => `${page.title}${page.space ? ` (${page.space})` : ""}${page.url ? `\n${page.url}` : ""}`,
           empty: (t) => t("app.confluence.no-pages"),
         },
         "child-pages": {
           item: (child) => `${child.title}${child.type && child.type !== "page" ? ` [${child.type}]` : ""}${child.url ? `\n${child.url}` : ""}`,
           empty: (t) => t("app.confluence.no-children"),
         },
       }),
     ),
   ],
   ```

   A search result's `excerpt` is the text around the match, if you want it in the list. A child's `type` tells a page from a folder or a whiteboard, and only a page has a `url`.

   `app.confluence.no-pages` and `app.confluence.no-children` are the app's own texts: `{ "app.confluence.no-pages": "No matching pages.", "app.confluence.no-children": "This page has no child pages." }` in `locales/en.json`, translated in its other [language files](https://lucabro81.github.io/mercury-fw/concepts/languages/). A plain string works too.

There's no environment variable to set: the links come from the tool, which knows the Confluence site each login belongs to.

This version is written for version 7 of the plugin contract and needs the framework at 0.75 or later: an older core skips it, and the log says why.

## Logins

The plugin acts as the person (`actsAs: "person"`): every command runs with the Confluence account of whoever the agent is talking to, so they see exactly what their account can. In the terminal (`mfw repl`) there's no person, and commands run as a Confluence **service account**.

The tool keeps every login under `~/.config/confluence-cli` (one folder per person, next to the service account's), and the plugin declares that folder in its `package.json` (`mercury.cliCredentials`) with the commands that set it up. Two things are set up once, on Atlassian's side and then in the app's container, pasting each credential's client id and secret when the tool asks (the [confluence tool's README](https://github.com/lucabro81/CLI-monorepo/tree/main/crates/confluence#setup) has the steps on Atlassian's side):

- the **service account**, created by an organization admin in admin.atlassian.com (Directory → Service accounts, an OAuth 2.0 credential for Confluence; Atlassian's guide: [Create OAuth 2.0 credential for service accounts](https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/)), which the terminal runs as;
- the **app people log in through**, created on developer.atlassian.com (Resource-level, sharing enabled under Distribution), with `<HTTP_SURFACE_PUBLIC_URL>/login/callback` among its callback addresses; Atlassian's guide: [OAuth 2.0 (3LO) apps](https://developer.atlassian.com/cloud/confluence/oauth-2-3lo-apps/).

Both need the permissions (Atlassian calls them scopes) the tool asks for when it logs in, the same list on either side: `read:confluence-user`, `search:confluence`, `read:confluence-content.summary`, `write:confluence-content` (classic), and `read:page:confluence`, `write:page:confluence`, `read:space:confluence`, `read:hierarchical-content:confluence`, `read:content.metadata:confluence`, `read:comment:confluence` (granular). The two `write:` scopes are there because the tool can write too: the plugin never runs those commands, but a login without them is refused.

```bash
mfw credentials setup @mercury-fw/plugin-confluence
mfw credentials setup @mercury-fw/plugin-confluence --user-app
mfw credentials check @mercury-fw/plugin-confluence
```

People log in on their own: the first time someone asks for something in Confluence, the agent tells them they need to log in, and the channel shows them the link ([the HTTP channel](../../channels/channel-http), with `HTTP_SURFACE_PUBLIC_URL`). After the consent they're sent back to the agent and ask again; the agent never falls back to the service account for them.

## In production

- **The logins** live on the app's credentials volume (`cli-credentials` in the compose file `mfw create` writes), so they survive a new image: back it up, and run `mfw credentials setup` once on the server, not only on your machine.
- **People's logins** need the HTTP channel reachable at `HTTP_SURFACE_PUBLIC_URL`, the address registered among the 3LO app's callbacks.
- **The image** is built for the server's platform: the tool the package downloads is a binary for the machine it installs on (`docker buildx build --platform linux/amd64` when you build on an ARM Mac for an x86 server).
- The container reaches `api.atlassian.com` and the Confluence site over HTTPS.
