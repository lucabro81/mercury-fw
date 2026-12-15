/**
 * Every package `mfw create` can put in a new app, grouped as the
 * documentation site groups them, and how each one is written into the app:
 * what its config imports and where it goes, the compose service and the
 * volumes it brings, the files it adds. What a package reads from the
 * environment and the capabilities it needs and provides aren't here: they
 * come from its own package.json (`mercury.env`, `mercury.needs`,
 * `mercury.provides`), read from the registry (`manifests.ts`).
 * `catalog.test.ts` checks every entry against the real package.
 */
import type { PackageCapabilities } from "./package-capabilities.ts";

/**
 * A context strategy as the profile's conversation (`const conversation`):
 * reopening a conversation from the store only with one, the memory's
 * summaries of what came before it only with the memory. `what` opens its
 * doc comment and ends mid-sentence, the rest says how it reopens.
 */
function conversationPart(has: (id: string) => boolean, factory: string, pkg: string, what: string[]): ConfigPart {
  const options = [...(has("memory") ? ["earlier: longTermMemory"] : []), ...(has("store-qdrant") ? [] : ["reopen: false"])];
  return {
    imports: [{ names: factory, package: pkg }],
    declaration: [
      "/**",
      ...what.slice(0, -1),
      what.at(-1)! +
        (has("store-qdrant")
          ? ", and the end of a\n * conversation the person reopens, from the conversation store" +
            (has("memory") ? ", with the\n * memory's summaries of what came before it." : ".")
          : "."),
      " */",
      `const conversation = ${factory}(${options.length > 0 ? `{ ${options.join(", ")} }` : ""});`,
    ].join("\n"),
    plugin: "conversation",
    conversation: "conversation",
  };
}

/** The groups of the catalog, in the order the list shows them: the folders of `packages/`. */
export const CATALOG_GROUPS = [
  { group: "channels", label: "Channels" },
  { group: "auth", label: "Auth providers" },
  { group: "directories", label: "Directories" },
  { group: "tools", label: "Tools" },
  { group: "memory", label: "Memory and context" },
  { group: "stores", label: "Stores" },
  { group: "traces", label: "Traces" },
  { group: "dev", label: "Development" },
] as const;

export type CatalogGroup = (typeof CATALOG_GROUPS)[number]["group"];

/** What the app's config imports: names from a package. */
export type ConfigImport = { names: string; package: string };

/** How an entry is written into `mercury.config.ts`, given what else the app has. */
export type ConfigPart = {
  imports: ConfigImport[];
  /** A `const` above the config, with its comment, that the rest refers to. */
  declaration?: string;
  /** An element of `plugins`, without indentation or comma. */
  plugin?: string;
  /** An element of `channels`. */
  channel?: string;
  /** An auth provider. */
  auth?: string;
  /** The directory. */
  directory?: string;
  /** Lines inside the config (indented, with their commas and comments): the stores, the traces. */
  lines?: string[];
  /** The `const` the default context profile keeps the conversation with. */
  conversation?: string;
  /** A `const` listed among the default context profile's layers. */
  layer?: string;
};

/** One package the app can include, by `id`: the package's name without its
 * scope (`zitadel-directory` for the directory `@mercury-fw/plugin-zitadel`
 * also exports). */
export type CatalogEntry = {
  id: string;
  group: CatalogGroup;
  package: string;
  /** What it writes into the config, from what else is chosen (`has(id)`). */
  config: (has: (id: string) => boolean) => ConfigPart;
  /** Used while developing only: a devDependency, which the image installs without. */
  dev?: true;
  formatter?: FormatterExample;
  /** Dependencies whose install scripts Bun must run (it runs none it isn't
   * told to trust): a CLI plugin's own package, which downloads its CLI. */
  trusts?: string[];
  /** A compose service next to the app (its lines under `services:`), which the app depends on. */
  service?: { name: string; lines: string[] };
  /** Named volumes it keeps: the mount on the app's service (when it has one) and the volume's name. */
  volumes?: Array<{ name: string; mount?: string }>;
  /** Lines under the app's service in the compose file (the HTTP surface's port). */
  appServiceLines?: string[];
  /** Files it adds to the app, by path. */
  files?: Record<string, string>;
  /** What it provides, when it's not all its package provides (one package, two entries). */
  provides?: string[];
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

/** An entry whose config is one export of its package, written in one slot. */
function simple(id: string, group: CatalogGroup, pkg: string, exportName: string, slot: "plugin" | "channel" | "auth" | "directory"): CatalogEntry {
  return { id, group, package: pkg, config: () => ({ imports: [{ names: exportName, package: pkg }], [slot]: exportName }) };
}

/** A tool plugin running a CLI, which its package downloads as it installs. */
function cliTool(id: string, exportName: string, extra: Partial<CatalogEntry> = {}): CatalogEntry {
  const pkg = `@mercury-fw/${id}`;
  return { ...simple(id, "tools", pkg, exportName, "plugin"), trusts: [pkg], ...extra };
}

export const CATALOG: CatalogEntry[] = [
  {
    ...simple("channel-google-chat", "channels", "@mercury-fw/channel-google-chat", "googleChatChannel", "channel"),
    // Pulled in by @google-cloud/pubsub; its postinstall only checks how
    // dependents spell its version range.
    trusts: ["protobufjs"],
  },
  {
    ...simple("channel-http", "channels", "@mercury-fw/channel-http", "httpChannel", "channel"),
    appServiceLines: [
      "    # The HTTP surface, on the host: every route but its OpenAPI document needs a token.",
      "    ports:",
      '      - "${HTTP_SURFACE_PORT:-4100}:${HTTP_SURFACE_PORT:-4100}"',
    ],
  },
  simple("auth-oidc", "auth", "@mercury-fw/auth-oidc", "oidcAuth", "auth"),
  simple("auth-static", "auth", "@mercury-fw/auth-static", "staticAuth", "auth"),
  simple("directory-static", "directories", "@mercury-fw/directory-static", "staticDirectory", "directory"),
  {
    ...simple("zitadel-directory", "directories", "@mercury-fw/plugin-zitadel", "zitadelDirectory", "directory"),
    // It calls the zitadel CLI, which the package downloads as it installs.
    trusts: ["@mercury-fw/plugin-zitadel"],
    provides: ["directory"],
  },
  cliTool("plugin-jira", "jiraPlugin", {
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
  }),
  cliTool("plugin-bitbucket", "bitbucketPlugin"),
  cliTool("plugin-atlassian-admin", "atlassianAdminPlugin"),
  // The tools only: the directory is the entry of its own above.
  cliTool("plugin-zitadel", "zitadelPlugin", { provides: [] }),
  cliTool("plugin-confluence", "confluencePlugin", {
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
  }),
  {
    id: "plugin-web-search",
    group: "tools",
    package: "@mercury-fw/plugin-web-search",
    trusts: ["@mercury-fw/plugin-web-search"],
    config: () => ({
      imports: [
        { names: "webSearchPlugin", package: "@mercury-fw/plugin-web-search" },
        { names: "searxngBackend", package: "@mercury-fw/web-search-searxng" },
      ],
      plugin: [
        "webSearchPlugin({",
        '      backend: searxngBackend({ url: process.env.SEARXNG_URL || "http://searxng:8080" }),',
        "      // Hosts whose pages anyone may read without being asked; each covers its subdomains.",
        "      allowedHosts: [],",
        "    })",
      ].join("\n"),
    }),
  },
  {
    // The web search's backend: the config hands it to the plugin.
    id: "web-search-searxng",
    group: "tools",
    package: "@mercury-fw/web-search-searxng",
    config: () => ({ imports: [] }),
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
    id: "conversation-window",
    group: "memory",
    package: "@mercury-fw/conversation-window",
    config: (has) =>
      conversationPart(has, "conversationWindow", "@mercury-fw/conversation-window", [
        " * The conversation each session keeps for the model: its recent messages,",
        " * summarized on the model once they pass 60000 characters",
      ]),
  },
  {
    id: "context-files",
    group: "memory",
    package: "@mercury-fw/context-files",
    config: (has) =>
      conversationPart(has, "contextFiles", "@mercury-fw/context-files", [
        " * The conversation each session keeps for the model, partly in files: long",
        " * tool outputs and older messages, read back on demand",
      ]),
  },
  {
    id: "wiki",
    group: "memory",
    package: "@mercury-fw/wiki",
    config: (has) => ({
      imports: [{ names: "wiki", package: "@mercury-fw/wiki" }],
      declaration: [
        "/**",
        " * The team's wiki: notes everyone shares (`curated/`) and each person's own,",
        " * in the vault at WIKI_VAULT_PATH, its index read at the start of each",
        " * session and the vault reviewed every night at 03:00." +
          (has("store-qdrant")
            ? " The review ends with\n * the dreaming pass: the notes used that day checked against the\n * conversations they were used in (`dreaming: false` turns it off)."
            : ""),
        " */",
        `const teamWiki = wiki(${has("store-qdrant") ? "{ review: { dreaming: {} } }" : ""});`,
      ].join("\n"),
      plugin: "teamWiki",
      layer: "teamWiki",
    }),
    volumes: [{ name: "wiki-vault", mount: "/app/wiki-vault" }],
  },
  {
    id: "memory",
    group: "memory",
    package: "@mercury-fw/memory",
    config: (has) => ({
      imports: [{ names: "memory", package: "@mercury-fw/memory" }],
      declaration: [
        "/**",
        " * What the assistant remembers of its conversations with each person: a",
        " * summary every few messages and when a conversation closes, the facts",
        has("wiki")
          ? " * about them it finds (promoted to their notes in the wiki), the last"
          : " * about them it finds, the last",
        " * conversation's summary at the start of a new one, and recall_verbatim.",
        " */",
        `const longTermMemory = memory(${has("wiki") ? "{ wiki: teamWiki }" : ""});`,
      ].join("\n"),
      plugin: "longTermMemory",
      layer: "longTermMemory",
    }),
  },
  {
    id: "archive",
    group: "memory",
    package: "@mercury-fw/archive",
    // Every conversation as it was said, in the conversation store, so a person reopens and lists it.
    config: () => ({ imports: [{ names: "archive", package: "@mercury-fw/archive" }], plugin: "archive()" }),
  },
  {
    id: "titles",
    group: "memory",
    package: "@mercury-fw/titles",
    config: () => ({ imports: [{ names: "titles", package: "@mercury-fw/titles" }], plugin: "titles()" }),
  },
  {
    id: "profile",
    group: "memory",
    package: "@mercury-fw/profile",
    config: () => ({ imports: [{ names: "profile", package: "@mercury-fw/profile" }], plugin: "profile()" }),
  },
  {
    id: "corrections",
    group: "memory",
    package: "@mercury-fw/corrections",
    config: () => ({ imports: [{ names: "corrections", package: "@mercury-fw/corrections" }], plugin: "corrections({ wiki: teamWiki })" }),
  },
  {
    id: "store-qdrant",
    group: "stores",
    package: "@mercury-fw/store-qdrant",
    config: () => ({
      imports: [{ names: "qdrantConversations, qdrantIndex", package: "@mercury-fw/store-qdrant" }],
      lines: [
        "  // Where the memory is found by meaning (what past conversations were about,",
        "  // what the agent learned about each person, the corrections to how a tool",
        "  // is used, and searching past messages): Qdrant, the compose service.",
        "  vectorIndex: qdrantIndex(),",
        "  // Where what was said is kept: every conversation, to reopen and list it,",
        "  // and its title. Qdrant, the compose service.",
        "  conversationStore: qdrantConversations(),",
      ],
    }),
    service: {
      name: "qdrant",
      lines: ["  qdrant:", "    image: qdrant/qdrant:v1", "    restart: unless-stopped", "    volumes:", "      - qdrant-data:/qdrant/storage"],
    },
    volumes: [{ name: "qdrant-data" }],
  },
  {
    id: "trace-jsonl",
    group: "traces",
    package: "@mercury-fw/trace-jsonl",
    config: () => ({
      imports: [{ names: "jsonlTraces", package: "@mercury-fw/trace-jsonl" }],
      lines: [
        "  // What the agent does, as events in traces/ in Mercury's data folder:",
        '  // a file per day, the last 7 days with activity kept. "meta" records names,',
        '  // outcomes and times; "args" also what the tools were given. Remove to record nothing.',
        '  traces: { sink: jsonlTraces(), level: "meta" },',
      ],
    }),
  },
  // The bench is run (`mfw bench`), not composed: nothing in the config.
  { id: "model-bench", group: "dev", package: "@mercury-fw/model-bench", dev: true, config: () => ({ imports: [] }) },
  // The Jira plugin it depends on downloads no CLI: the suite fakes it, so it isn't trusted to.
  { id: "bench-jira", group: "dev", package: "@mercury-fw/bench-jira", dev: true, config: () => ({ imports: [] }) },
];

/** What `entry` needs, uses and provides: its package's declaration, with
 * what it provides narrowed when the entry says (one package, two entries). */
export function entryCapabilities(entry: CatalogEntry, declared: PackageCapabilities): PackageCapabilities {
  return entry.provides === undefined ? declared : { ...declared, provides: entry.provides };
}

/** The catalog entry with `id`, or undefined when there is none. */
export function findEntry(id: string): CatalogEntry | undefined {
  return CATALOG.find((e) => e.id === id);
}
