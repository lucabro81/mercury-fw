/**
 * The channels, auth providers, tool plugins and user directories `mfw create` can put in a new app. Written
 * by hand for now: once the packages are published, each plugin will describe
 * itself (kind, export, env vars) and this list goes away. `catalog.test.ts`
 * checks every entry against the real package until then.
 */

/** One environment variable an entry reads, as it appears in the app's env
 * example: `value` is the example value, empty when the deployer must fill it. */
export type EnvVar = { name: string; comment: string; value?: string };

/** A channel, auth provider, tool plugin or user directory the app can include.
 * `id` is the plugin's own `name` (what the logs and `dependsOn` call it; for a
 * directory, the choice's name), `exportName` the value the app's config
 * imports from `package`. An auth provider goes with the HTTP channel, which
 * doesn't start without one; a directory goes with any channel. */
export type CatalogEntry = {
  id: string;
  kind: "channel" | "auth" | "tool" | "directory";
  package: string;
  exportName: string;
  /** The export makes the plugin, with no arguments: the config calls it (`guestWifiPlugin()`). */
  factory?: true;
  env: EnvVar[];
  formatter?: FormatterExample;
  /** Dependencies whose install scripts Bun must run for this entry (Bun runs
   * none it isn't told to trust), on top of a tool plugin's own package. */
  trusts?: string[];
  /** For a plugin built by calling its export: what the config writes in
   * `plugins` (indented as an element of it) and the other imports that needs,
   * whose packages the app depends on too. */
  build?: { expression: string; imports: Array<{ names: string; package: string }> };
  /** A compose service the entry needs next to the app (its lines under
   * `services:`), which the app then depends on. */
  service?: { name: string; lines: string[] };
  /** Files the entry adds to the app, by path. */
  files?: Record<string, string>;
};

/** SearXNG's settings for the web search plugin, mounted into its container. */
const SEARXNG_SETTINGS = `# SearXNG for the web search plugin. Only the app reaches it, on the compose
# network: nothing of it is published on the host. The secret comes from
# SEARXNG_SECRET in the app's env file.
use_default_settings: true
server:
  # Only Mercury asks: no rate limiting, no image proxy.
  limiter: false
  image_proxy: false
search:
  # The plugin reads the results as JSON, which is off by default.
  formats:
    - html
    - json
`;

/** Starting formatter rules for a plugin that hands the user lists: without a
 * rule a kind of list isn't shown, so the scaffolded config wraps the plugin
 * with these. `displaysType` is the type the plugin exports for its kinds,
 * `helpers` the code the rules use (written above the config), `rules` the
 * `kind: rule` lines, `messages` the English texts they show the person
 * (`app.` keys, written into the app's `locales/en.json`). Once written,
 * they're the app's to change. */
export type FormatterExample = { displaysType: string; helpers: string; rules: string[]; messages?: Record<string, string> };

export const CATALOG: CatalogEntry[] = [
  {
    id: "google-chat",
    kind: "channel",
    package: "@mercury-fw/channel-google-chat",
    exportName: "googleChatChannel",
    // Pulled in by @google-cloud/pubsub; its postinstall only checks how
    // dependents spell its version range.
    trusts: ["protobufjs"],
    env: [
      {
        name: "GOOGLE_CHAT_PUBSUB_SUBSCRIPTION",
        comment: "Pub/Sub subscription the Chat app's events arrive on (projects/<p>/subscriptions/<s>); empty leaves Google Chat inert",
      },
      { name: "GOOGLE_CHAT_APP_CLIENT_EMAIL", comment: "Service account the Chat app authenticates as" },
      { name: "GOOGLE_CHAT_APP_PRIVATE_KEY", comment: "That service account's private key (PEM)" },
    ],
  },
  {
    id: "http",
    kind: "channel",
    package: "@mercury-fw/channel-http",
    exportName: "httpChannel",
    env: [
      { name: "HTTP_SURFACE_PORT", comment: "Port of the HTTP surface", value: "4100" },
      { name: "HTTP_SURFACE_CORS_ORIGIN", comment: "Origin allowed to call the HTTP surface from a browser, if any" },
      { name: "HTTP_SURFACE_PUBLIC_URL", comment: "Address people's browsers reach the HTTP surface at, for logging in to the services plugins act on as them" },
      { name: "HTTP_SURFACE_RESUME_MAX_CHARS", comment: "Characters of a reopened conversation that come back to the model (empty: the conversation window's own, 0: off)" },
    ],
  },
  {
    id: "oidc",
    kind: "auth",
    package: "@mercury-fw/auth-oidc",
    exportName: "oidcAuth",
    env: [
      { name: "OIDC_ISSUER", comment: "Required: the OpenID Connect issuer's URL, as tokens carry it in iss (https://<instance>.zitadel.cloud)" },
      { name: "OIDC_AUDIENCE", comment: "Required: the client id the UI calling the HTTP surface is registered with on the issuer (tokens carry it in aud)" },
    ],
  },
  {
    id: "static",
    kind: "auth",
    package: "@mercury-fw/auth-static",
    exportName: "staticAuth",
    env: [
      {
        name: "AUTH_STATIC_TOKENS",
        comment: 'Required: JSON from bearer token to user, a line per caller from mfw auth-static new-token: {"sha256:<hex>": {"id": "billing"}}',
      },
    ],
  },
  {
    id: "jira",
    kind: "tool",
    package: "@mercury-fw/plugin-jira",
    exportName: "jiraPlugin",
    env: [{ name: "JIRA_SITE_URL", comment: "Required: the Jira site the issue links point to (https://<site>.atlassian.net)" }],
    formatter: {
      displaysType: "JiraDisplays",
      helpers: [
        "/** One Jira issue in a search result: key, status in brackets when there is",
        " * one, summary, and the browse link on its own line. A starting point: change",
        " * it to change how Jira lists read. */",
        'const jiraIssueLine = (issue: JiraDisplays["issue-list"]) =>',
        '  `${issue.key} ${issue.status ? `[${issue.status}] ` : ""}${issue.summary}\\n${issue.url}`;',
      ].join("\n"),
      rules: ['"issue-list": { item: jiraIssueLine, empty: (t) => t("app.jira.no-issues") },'],
      messages: { "app.jira.no-issues": "No matching issues." },
    },
  },
  {
    id: "bitbucket",
    kind: "tool",
    package: "@mercury-fw/plugin-bitbucket",
    exportName: "bitbucketPlugin",
    env: [],
  },
  {
    id: "atlassian-admin",
    kind: "tool",
    package: "@mercury-fw/plugin-atlassian-admin",
    exportName: "atlassianAdminPlugin",
    env: [],
  },
  {
    id: "zitadel",
    kind: "tool",
    package: "@mercury-fw/plugin-zitadel",
    exportName: "zitadelPlugin",
    env: [],
  },
  {
    id: "web-search",
    kind: "tool",
    package: "@mercury-fw/plugin-web-search",
    exportName: "webSearchPlugin",
    env: [
      { name: "SEARXNG_URL", comment: "SearXNG, the compose service the web search asks", value: "http://searxng:8080" },
      { name: "SEARXNG_SECRET", comment: "Required: SearXNG's secret key, any long random string (openssl rand -hex 32)" },
    ],
    build: {
      expression: [
        "    webSearchPlugin({",
        '      backend: searxngBackend({ url: process.env.SEARXNG_URL || "http://searxng:8080" }),',
        "      // Hosts whose pages anyone may read without being asked; each covers its subdomains.",
        "      allowedHosts: [],",
        "    })",
      ].join("\n"),
      imports: [{ names: "searxngBackend", package: "@mercury-fw/web-search-searxng" }],
    },
    service: {
      name: "searxng",
      lines: [
        "  searxng:",
        "    # SearXNG publishes no major version tags, only latest and dated ones.",
        "    image: searxng/searxng:latest",
        "    restart: unless-stopped",
        "    environment:",
        "      # SearXNG exits on its default key: without one, compose says so instead.",
        "      SEARXNG_SECRET: ${SEARXNG_SECRET:?set SEARXNG_SECRET in .env (see .env.example)}",
        "    volumes:",
        "      - ./searxng/settings.yml:/etc/searxng/settings.yml:ro",
      ],
    },
    files: { "searxng/settings.yml": SEARXNG_SETTINGS },
  },
  {
    id: "confluence",
    kind: "tool",
    package: "@mercury-fw/plugin-confluence",
    exportName: "confluencePlugin",
    env: [],
    formatter: {
      displaysType: "ConfluenceDisplays",
      helpers: [
        "/** One page in a Confluence search result: its title, its space in parentheses",
        " * when there is one, and its link on its own line. A starting point: change it",
        " * to change how Confluence search results read (each item also has an excerpt). */",
        'const confluencePageLine = (page: ConfluenceDisplays["page-list"]) =>',
        '  `${page.title}${page.space ? ` (${page.space})` : ""}${page.url ? `\\n${page.url}` : ""}`;',
        "",
        "/** One child of a Confluence page: its title, its type in brackets when it isn't",
        " * a page (a folder, a whiteboard), and its link on its own line when it has one. */",
        'const confluenceChildLine = (child: ConfluenceDisplays["child-pages"]) =>',
        '  `${child.title}${child.type && child.type !== "page" ? ` [${child.type}]` : ""}${child.url ? `\\n${child.url}` : ""}`;',
      ].join("\n"),
      rules: [
        '"page-list": { item: confluencePageLine, empty: (t) => t("app.confluence.no-pages") },',
        '"child-pages": { item: confluenceChildLine, empty: (t) => t("app.confluence.no-children") },',
      ],
      messages: { "app.confluence.no-pages": "No matching pages.", "app.confluence.no-children": "This page has no child pages." },
    },
  },
  {
    id: "static",
    kind: "directory",
    package: "@mercury-fw/directory-static",
    exportName: "staticDirectory",
    env: [
      {
        name: "DIRECTORY_STATIC_PEOPLE",
        comment:
          'Required: the people, as JSON: [{"id": "alice", "roles": ["mercury.act-as-self"], "identities": ["static:alice"]}]',
      },
    ],
  },
  {
    id: "zitadel",
    kind: "directory",
    package: "@mercury-fw/plugin-zitadel",
    exportName: "zitadelDirectory",
    env: [
      { name: "ZITADEL_PROJECT_ID", comment: "Required: the ZITADEL project whose roles count" },
      { name: "ZITADEL_GOOGLE_IDP_ID", comment: "The Google identity provider's id in ZITADEL, to recognise Google Chat senders" },
      {
        name: "ZITADEL_AUTH_PROVIDER",
        comment: "The auth provider whose tokens come from this ZITADEL, when the agent accepts several issuers: oidc-<name> for createOidcAuth({ name }) (empty: oidc)",
      },
    ],
    // It calls the zitadel CLI, which the package downloads as it installs.
    trusts: ["@mercury-fw/plugin-zitadel"],
  },
];

/** The catalog entry of `kind` with `id`, or undefined when there is none. */
export function findEntry(kind: CatalogEntry["kind"], id: string): CatalogEntry | undefined {
  return CATALOG.find((e) => e.kind === kind && e.id === id);
}
