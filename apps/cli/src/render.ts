/// <reference path="./template.d.ts" />
/**
 * Turns the wizard's answers into the new app's files, as a `path → content`
 * map, without touching the disk (`write.ts` does that). The static files come
 * from `template/` imported as text, so they are bundled with the CLI; the
 * config (with the persona), the manifest, the env example, the compose file
 * and the README are generated from the selection. Channels and plugins are always
 * written in catalog order, whatever order they were chosen in; the auth
 * provider, when there is one, after the channels.
 */
import { DEFAULT_PERSONA_TONE, assistantNameOf } from "@mercury-fw/core";
import { CATALOG, type CatalogEntry, type EnvVar } from "./catalog.ts";
import indexTs from "../template/src/index.ts.tpl" with { type: "text" };
import replTs from "../template/src/repl.ts.tpl" with { type: "text" };
import tsconfigJson from "../template/tsconfig.json.tpl" with { type: "text" };
import gitignore from "../template/gitignore.tpl" with { type: "text" };
import dockerignore from "../template/dockerignore.tpl" with { type: "text" };
import dockerfile from "../template/Dockerfile.tpl" with { type: "text" };
import { agentFiles } from "./agent-files.ts";
import { findStarter, STARTERS, type Starter } from "./starters.ts";

/** What the new app is made of. `versions` maps each package the app depends
 * on to the version its range is written against. */
export type RenderInput = {
  name: string;
  assistantName: string;
  role: string;
  channels: string[];
  plugins: string[];
  /** The HTTP channel's auth provider: required with it, refused without it. */
  auth?: string;
  /** The user directory: who the people are and their roles. */
  directory?: string;
  /** The starter the app begins from (see `starters.ts`): its e2e test and README section. */
  starter?: string;
  versions: Record<string, string>;
};

/** An app name that is a valid unscoped npm name and a valid prefix for the
 * compose volume names. */
const APP_NAME = /^[a-z0-9][a-z0-9._-]*$/;
const APP_NAME_MAX = 214;

/** The variables the core reads, first in every app's env example. */
export const CORE_ENV: EnvVar[] = [
  {
    name: "OLLAMA_HOST",
    comment: "Model endpoint (Ollama-compatible). Ollama running on the Docker host is host.docker.internal.",
    value: "http://host.docker.internal:11434",
  },
  { name: "OLLAMA_MODEL", comment: "Chat model the assistant runs on" },
  { name: "OLLAMA_THINK", comment: "false for a chat model that doesn't support thinking (empty: on)" },
  { name: "OLLAMA_TEMPERATURE", comment: "The chat model's temperature, from 0 up (empty: the model's own)" },
  { name: "OLLAMA_TOP_P", comment: "The chat model's top_p, above 0 and at most 1 (empty: the model's own)" },
  { name: "OLLAMA_TOP_K", comment: "The chat model's top_k, a whole number from 1 up (empty: the model's own)" },
  { name: "OLLAMA_CAPACITY", comment: "How many requests the chat model's runtime serves at once (empty: 1)" },
  {
    name: "OLLAMA_BACKGROUND_SLOTS",
    comment: "How many of those the work nobody waits on may take, below the capacity when it's above 1 (empty: 1)",
  },
  { name: "OLLAMA_EMBEDDING_MODEL", comment: "Embedding model for the episodic memory", value: "nomic-embed-text" },
  { name: "QDRANT_URL", comment: "Qdrant, the compose service", value: "http://qdrant:6333" },
  { name: "WIKI_VAULT_PATH", comment: "Wiki vault, the named volume's mount point", value: "/app/wiki-vault" },
  {
    name: "MERCURY_DATA_PATH",
    comment: "Mercury's own state (account links, profiles, plugins' data, traces), the named volume's mount point",
    value: "/app/data",
  },
  {
    name: "TURN_STALL_TIMEOUT_MS",
    comment: "How long a streaming turn waits for the model's next token before it's stopped with an error (0 turns it off)",
    value: "120000",
  },
];

/** Above the config: the turn model, its name, settings and capacity each from its env variable (#355, #383). */
const MAIN_MODEL = [
  "/**",
  " * The model the assistant runs on, from .env: a setting left empty is the",
  " * model's own (thinking stays on); capacity, how many requests its runtime",
  " * serves at once, is 1, and so is backgroundSlots, how many of them the work",
  " * nobody waits on may take.",
  " */",
  "const main = ollamaModel(process.env.OLLAMA_MODEL, {",
  '  think: envBoolean("OLLAMA_THINK", true),',
  '  temperature: envNumber("OLLAMA_TEMPERATURE"),',
  '  topP: envNumber("OLLAMA_TOP_P"),',
  '  topK: envNumber("OLLAMA_TOP_K"),',
  '  capacity: envNumber("OLLAMA_CAPACITY"),',
  '  backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),',
  "});",
].join("\n");

/** The config's `models` section: the model of each of the core's roles (#383). */
const MODELS_SECTION = [
  "  // The models it runs on, by role: the turns on `main`, and the work no one",
  "  // waits on too unless a `background` model is added here; the memory",
  "  // found by meaning is embedded with `embedding`.",
  "  models: {",
  "    turn: main,",
  '    embedding: ollamaEmbedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),',
  "  },",
].join("\n");

/** Above the config's `version`: what it does, and what it doesn't. */
const VERSION_COMMENT = [
  "  // The app's version, from package.json: GET /version shows it next to the",
  "  // framework's, to anyone (no token). Mercury never changes it, and a new",
  "  // one shows once the app is rebuilt. Remove this line to show none.",
].join("\n");

const CONFIG_HEADER = `/**
 * This app's composition: the tool plugins and channels it runs, the auth
 * provider when a channel needs one, how the lists its plugins hand over read,
 * the assistant's persona and the languages it speaks (\`i18n\`: a file per
 * language in \`locales/\`, \`en.json\` overriding the English texts) and its version
 * (\`version\`, its \`package.json\`'s, shown on the HTTP channel's \`/version\`) and where
 * the traces of what it does go (\`traces\`). The entrypoints
 * (\`src/index.ts\`, \`src/repl.ts\`) hand this config to \`composeMercury\`.
 *
 * Every tool plugin and channel declared here is active.
 */`;

/** The trace sink every new app declares, writing the traces to files in Mercury's data folder. */
export const TRACE_SINK_PACKAGE = "@mercury-fw/trace-jsonl";

/** The vector index and the conversation store every new app declares: Qdrant, the compose service. */
export const VECTOR_INDEX_PACKAGE = "@mercury-fw/store-qdrant";

/** The packages keeping memory every new app declares: framework packages, at the CLI's version. */
export const MEMORY_PACKAGES = [
  "@mercury-fw/conversation-window",
  "@mercury-fw/wiki",
  "@mercury-fw/archive",
  "@mercury-fw/titles",
  "@mercury-fw/profile",
  "@mercury-fw/memory",
  "@mercury-fw/corrections",
];

/** Above the config: the wiki, the memory and the conversation every new app keeps, and what the other memory plugins do. */
const CONVERSATION = [
  "/**",
  " * The team's wiki: notes everyone shares (`curated/`) and each person's own,",
  " * in the vault at WIKI_VAULT_PATH, its index read at the start of each",
  " * session and the vault reviewed every night at 03:00. The review ends with",
  " * the dreaming pass: the notes used that day checked against the",
  " * conversations they were used in (`dreaming: false` turns it off).",
  " */",
  "const teamWiki = wiki({ review: { dreaming: {} } });",
  "",
  "/**",
  " * What the assistant remembers of its conversations with each person: a",
  " * summary every few messages and when a conversation closes, the facts",
  " * about them it finds (promoted to their notes in the wiki), the last",
  " * conversation's summary at the start of a new one, and recall_verbatim.",
  " */",
  "const longTermMemory = memory({ wiki: teamWiki });",
  "",
  "/**",
  " * The conversation each session keeps for the model: its recent messages,",
  " * summarized on the model once they pass 60000 characters, and the end of a",
  " * conversation the person reopens, from the conversation store, with the",
  " * memory's summaries of what came before it.",
  " */",
  "const conversation = conversationWindow({ earlier: longTermMemory });",
  "",
  "/*",
  " * Also declared in `plugins`: `archive()` keeps every conversation as it was",
  " * said, in the conversation store, so a person reopens and lists it;",
  " * `titles()` names each one after its first turn; `profile()` lets the",
  " * assistant save how each person wants to be called, their time zone and",
  " * their language; `corrections()` learns from a command that failed and the",
  " * one that worked, and writes the rule in the wiki. Remove one to do",
  " * without what it does.",
  " */",
].join("\n");

/** The config's `context`: the default profile, keeping the conversation, the wiki's index and the memory's recap. */
const CONTEXT_SECTION = [
  "  // What the model reads besides each message: the conversation `conversation`",
  "  // keeps (remove it here and from plugins to keep none, and each message is",
  "  // read alone), and the context layers of the plugins listed in `layers`.",
  "  context: { profiles: { default: { conversation, layers: [teamWiki, longTermMemory], budget: { maxChars: 8000 } } } },",
].join("\n");

/** The config's `vectorIndex` and `conversationStore` entries, with what each holds. */
const VECTOR_INDEX_SECTION = [
  "  // Where the memory is found by meaning (what past conversations were about,",
  "  // what the agent learned about each person, the corrections to how a tool",
  "  // is used, and searching past messages): Qdrant, the compose service.",
  "  // Remove to keep no memory.",
  "  vectorIndex: qdrantIndex(),",
  "  // Where what was said is kept: every conversation, to reopen and list it,",
  "  // and its title. Qdrant, the compose service. Remove to archive nothing.",
  "  conversationStore: qdrantConversations(),",
].join("\n");

/** The config's `traces` entry, with what it records and where. */
const TRACES_SECTION = [
  "  // What the agent does, as events in traces/ in Mercury's data folder:",
  "  // a file per day, the last 7 days with activity kept. \"meta\" records names,",
  "  // outcomes and times; \"args\" also what the tools were given. Remove to record nothing.",
  '  traces: { sink: jsonlTraces(), level: "meta" },',
].join("\n");

/** Builds every file of the new app. Throws on an invalid app name, an empty
 * assistant name or role, an id the catalog doesn't have, or a package with no
 * version in `input.versions`. */
export function renderApp(input: RenderInput): Map<string, string> {
  validate(input);
  const channels = selected("channel", input.channels);
  const tools = selected("tool", input.plugins);
  const auth = selected("auth", input.auth === undefined ? [] : [input.auth])[0];
  const directory = selected("directory", input.directory === undefined ? [] : [input.directory])[0];
  const assistantName = input.assistantName.trim();
  const starter = input.starter === undefined ? undefined : findStarter(input.starter);

  const extraFiles = [...channels, ...tools].flatMap((e) => Object.entries(e.files ?? {}));
  const services = tools.flatMap((t) => (t.service ? [t.service] : []));
  return new Map([
    ...extraFiles,
    ...agentFiles(input.name),
    ...(starter ? [[`e2e/${starter.id}.e2e.ts`, starter.e2e] as [string, string]] : []),
    [".dockerignore", dockerignore],
    [".env.example", renderEnv(channels, auth, tools, directory)],
    [".gitignore", gitignore],
    ["Dockerfile", dockerfile],
    ["README.md", renderReadme(input.name, channels, auth, tools, directory, starter)],
    ["docker-compose.yml", renderCompose(input.name, channels.some((c) => c.id === "http"), services)],
    ["locales/en.json", renderEnglish(tools)],
    ["mercury.config.ts", renderConfig(assistantName, input.role, channels, auth, tools, directory)],
    ["package.json", renderPackageJson(input.name, channels, auth, tools, input.versions, directory)],
    ["src/index.ts", indexTs],
    ["src/repl.ts", replTs],
    ["tsconfig.json", tsconfigJson],
  ]);
}

/** Why `name` can't be an app name, or undefined when it can. Shared with the
 * wizard, which checks the name as it's typed. */
export function appNameError(name: string): string | undefined {
  if (!APP_NAME.test(name) || name.length > APP_NAME_MAX) {
    return `Invalid app name "${name}": lowercase letters, digits, ".", "_" and "-", starting with a letter or digit`;
  }
  return undefined;
}

/** Rejects what would produce a broken app, naming the valid choices. */
function validate(input: RenderInput): void {
  const nameError = appNameError(input.name);
  if (nameError !== undefined) {
    throw new Error(nameError);
  }
  if (!input.assistantName.trim()) {
    throw new Error("The assistant name can't be empty");
  }
  if (!input.role.trim()) {
    throw new Error("The assistant's role can't be empty");
  }
  if (/[\r\n]/.test(input.assistantName) || /[\r\n]/.test(input.role)) {
    throw new Error("The assistant name and role must each be one line");
  }
  // What the app would refuse at startup.
  assistantNameOf({ name: input.assistantName });
  const selection =
    selectionError(input.channels, input.plugins, input.auth, input.directory) ?? pairingError(input.channels, input.auth);
  if (selection !== undefined) {
    throw new Error(selection);
  }
  if (input.starter !== undefined) {
    const starter = findStarter(input.starter);
    if (starter === undefined) {
      throw new Error(`Unknown starter "${input.starter}" (valid: ${STARTERS.map((s) => s.id).join(", ")})`);
    }
    // Its e2e test calls these plugins: without them it can't pass.
    const missing = starter.plugins.filter((p) => !input.plugins.includes(p));
    if (missing.length > 0) throw new Error(`The ${starter.id} starter needs the ${missing.join(", ")} plugin`);
  }
}

/** The ids of the catalog entries of `kind`. */
const idsOf = (kind: CatalogEntry["kind"]): string[] => CATALOG.filter((e) => e.kind === kind).map((e) => e.id);

/** Names the first channel, plugin, auth provider or directory id the catalog
 * doesn't have, with the valid ones, or undefined when all are known. Shared
 * with the command, which checks the flags before asking anything. */
export function selectionError(channels: string[], plugins: string[], auth?: string, directory?: string): string | undefined {
  for (const [kind, ids, label] of [
    ["channel", channels, "channel"],
    ["tool", plugins, "plugin"],
    ["auth", auth === undefined ? [] : [auth], "auth provider"],
    ["directory", directory === undefined ? [] : [directory], "directory"],
  ] as const) {
    const valid = idsOf(kind);
    const unknown = ids.find((id) => !valid.includes(id));
    if (unknown !== undefined) {
      return `Unknown ${label} "${unknown}" (valid: ${valid.join(", ")})`;
    }
  }
  return undefined;
}

/** What's wrong with pairing the HTTP channel and the auth provider: it
 * doesn't start without one, and one without it has nothing to authenticate.
 * Undefined when they go together. Shared with the command, which checks it
 * before writing when nothing will ask (`--yes`). */
export function pairingError(channels: string[], auth?: string): string | undefined {
  const http = channels.includes("http");
  if (http && auth === undefined) return `The http channel needs an auth provider (valid: ${idsOf("auth").join(", ")})`;
  if (!http && auth !== undefined) return `The auth provider "${auth}" goes with the http channel, which isn't chosen`;
  return undefined;
}

/** The catalog entries of `kind` among `ids`, deduplicated, in catalog order. */
function selected(kind: CatalogEntry["kind"], ids: string[]): CatalogEntry[] {
  return CATALOG.filter((e) => e.kind === kind && ids.includes(e.id));
}

/** What the core's persona texts write where the assistant's name goes. */
const ASSISTANT = "{{assistant}}";

/** `text` as the inside of a template literal: backslashes, backticks and `${` stay text. */
function templateText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

/** One line of the persona as config source: a template literal referring to
 * the config's `name` where the line names the assistant, a string otherwise. */
function personaLine(line: string): string {
  if (!line.includes(ASSISTANT)) return JSON.stringify(line);
  return `\`${line.split(ASSISTANT).map(templateText).join("${name}")}\``;
}

/** The config's `persona`: the name, the role as the identity, and the core's
 * default tone written out line by line, so the whole persona is there to edit. */
function renderPersona(role: string): string[] {
  return [
    "  persona: {",
    "    name,",
    `    identity: ${personaLine(`You are ${ASSISTANT}, ${role.trim().replace(/\.+$/, "")}.`)},`,
    "    tone: [",
    ...DEFAULT_PERSONA_TONE.split("\n").map((line) => `      ${personaLine(line)},`),
    '    ].join("\\n"),',
    "  },",
  ];
}

/** `locales/en.json`: the English texts of the chosen plugins' starting
 * formatter rules (the app's own `app.` keys), `{}` when there are none. */
function renderEnglish(tools: CatalogEntry[]): string {
  const messages = Object.assign({}, ...tools.map((t) => t.formatter?.messages ?? {})) as Record<string, string>;
  return Object.keys(messages).length === 0 ? "{}\n" : `${JSON.stringify(messages, null, 2)}\n`;
}

/** `mercury.config.ts`: imports, the assistant's name, the formatter helpers of
 * the plugins that have any, then the config with the persona, each plugin
 * (wrapped in the formatter when it has starting rules) and channel. */
function renderConfig(
  assistantName: string,
  role: string,
  channels: CatalogEntry[],
  auth: CatalogEntry | undefined,
  tools: CatalogEntry[],
  directory: CatalogEntry | undefined,
): string {
  const withRules = tools.filter((t) => t.formatter);
  const imports = [
    'import { defineMercuryConfig, envBoolean, envNumber, ollamaEmbedding, ollamaModel } from "@mercury-fw/core";',
    'import en from "./locales/en.json";',
    'import pkg from "./package.json";',
  ];
  if (withRules.length > 0) {
    imports.push('import { formatterPlugin, formatter } from "@mercury-fw/formatter";');
  }
  for (const t of tools) {
    const names = t.formatter ? `${t.exportName}, type ${t.formatter.displaysType}` : t.exportName;
    imports.push(`import { ${names} } from "${t.package}";`);
    for (const extra of t.build?.imports ?? []) imports.push(`import { ${extra.names} } from "${extra.package}";`);
  }
  for (const c of [...channels, ...(auth ? [auth] : []), ...(directory ? [directory] : [])]) {
    imports.push(`import { ${c.exportName} } from "${c.package}";`);
  }
  imports.push(`import { jsonlTraces } from "${TRACE_SINK_PACKAGE}";`);
  imports.push(`import { qdrantConversations, qdrantIndex } from "${VECTOR_INDEX_PACKAGE}";`);
  imports.push('import { conversationWindow } from "@mercury-fw/conversation-window";');
  imports.push('import { wiki } from "@mercury-fw/wiki";');
  imports.push('import { archive } from "@mercury-fw/archive";');
  imports.push('import { titles } from "@mercury-fw/titles";');
  imports.push('import { profile } from "@mercury-fw/profile";');
  imports.push('import { memory } from "@mercury-fw/memory";');
  imports.push('import { corrections } from "@mercury-fw/corrections";');

  const helpers = withRules.map((t) => `${t.formatter?.helpers}\n\n`).join("");

  const plugins =
    tools.length === 0
      ? "  plugins: [conversation, teamWiki, longTermMemory, archive(), titles(), profile(), corrections({ wiki: teamWiki })],"
      : [
          "  plugins: [",
          "    conversation,",
          "    teamWiki,",
          "    longTermMemory,",
          "    archive(),",
          "    titles(),",
          "    profile(),",
          "    corrections({ wiki: teamWiki }),",
          ...tools.map(renderPluginEntry),
          "  ],",
        ].join("\n");
  const channelList = `  channels: [${channels.map(configValue).join(", ")}],`;

  return [
    CONFIG_HEADER,
    ...imports,
    "",
    "/** The assistant's name: what the persona calls it, and every text the model reads. */",
    `const name = ${JSON.stringify(assistantName)};`,
    "",
    MAIN_MODEL,
    "",
    CONVERSATION,
    "",
    `${helpers}export default defineMercuryConfig({`,
    ...renderPersona(role),
    plugins,
    channelList,
    ...(auth ? [`  auth: ${configValue(auth)},`] : []),
    ...(directory ? [`  directory: ${configValue(directory)},`] : []),
    VECTOR_INDEX_SECTION,
    MODELS_SECTION,
    CONTEXT_SECTION,
    "  i18n: { locales: { en } },",
    TRACES_SECTION,
    VERSION_COMMENT,
    "  version: pkg.version,",
    "});",
    "",
  ].join("\n");
}

/** What the config writes for `entry`: its export, called when it makes the plugin. */
export function configValue(entry: CatalogEntry): string {
  return entry.factory ? `${entry.exportName}()` : entry.exportName;
}

/** One element of the config's `plugins` array. */
function renderPluginEntry(t: CatalogEntry): string {
  if (t.build) return `${t.build.expression},`;
  if (!t.formatter) {
    return `    ${configValue(t)},`;
  }
  return [
    "    formatterPlugin(",
    `      ${configValue(t)},`,
    `      formatter<${t.formatter.displaysType}>({`,
    ...t.formatter.rules.map((r) => `        ${r}`),
    "      }),",
    "    ),",
  ].join("\n");
}

/** The packages an entry brings into the app: its own, and those its config imports. */
export function entryPackages(e: CatalogEntry): string[] {
  return [e.package, ...(e.build?.imports ?? []).map((i) => i.package)];
}

/** `package.json`: the core, the formatter when a plugin is wrapped in it, the
 * chosen packages, and every tool plugin trusted to run its postinstall (it
 * downloads the plugin's CLI), plus what a chosen entry says it needs trusted. */
function renderPackageJson(
  name: string,
  channels: CatalogEntry[],
  auth: CatalogEntry | undefined,
  tools: CatalogEntry[],
  versions: Record<string, string>,
  directory: CatalogEntry | undefined,
): string {
  const chosen = [...channels, ...(auth ? [auth] : []), ...tools, ...(directory ? [directory] : [])];
  const packages = [...new Set(["@mercury-fw/core", TRACE_SINK_PACKAGE, VECTOR_INDEX_PACKAGE, ...MEMORY_PACKAGES, ...chosen.flatMap(entryPackages)])];
  if (tools.some((t) => t.formatter)) {
    packages.push("@mercury-fw/formatter");
  }
  const dependencies: Record<string, string> = {};
  for (const pkg of packages.sort()) {
    const version = versions[pkg];
    if (version === undefined) {
      throw new Error(`No version known for ${pkg}`);
    }
    dependencies[pkg] = `^${version}`;
  }
  const cli = versions["@mercury-fw/cli"];
  if (cli === undefined) {
    throw new Error("No version known for @mercury-fw/cli");
  }
  const manifest: Record<string, unknown> = {
    name,
    version: "0.1.0",
    type: "module",
    private: true,
    // The app's own plugins, each a package of its own under plugins/.
    workspaces: ["plugins/*"],
    scripts: { start: "bun src/index.ts", repl: "bun src/repl.ts", typecheck: "tsc --noEmit", test: "bun test" },
    dependencies,
    // The CLI in the app itself, at the framework's version: a global `mfw`
    // hands the app's commands over to it.
    devDependencies: { "@mercury-fw/cli": `^${cli}`, "@types/bun": "^1.4.2", typescript: "^6.0.3" },
  };
  const trusted = [...new Set([...tools.map((t) => t.package), ...chosen.flatMap((e) => e.trusts ?? [])])];
  if (trusted.length > 0) {
    manifest.trustedDependencies = trusted.sort();
  }
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The env example: the core's variables, then a section per chosen entry
 * that reads any variable. */
function renderEnv(
  channels: CatalogEntry[],
  auth: CatalogEntry | undefined,
  tools: CatalogEntry[],
  directory: CatalogEntry | undefined,
): string {
  const block = (vars: EnvVar[]) => vars.map((v) => `# ${v.comment}\n${v.name}=${v.value ?? ""}`).join("\n");
  const sections = [block(CORE_ENV)];
  for (const entry of [...channels, ...(auth ? [auth] : []), ...tools, ...(directory ? [directory] : [])]) {
    if (entry.env.length > 0) {
      // A directory can share its id with a tool plugin of the same package.
      sections.push(`# --- ${entry.id}${entry.kind === "directory" ? " directory" : ""}\n${block(entry.env)}`);
    }
  }
  return `${sections.join("\n\n")}\n`;
}

/** `docker-compose.yml`: the app and Qdrant, with named volumes prefixed by the
 * app's name, the CLI credentials one included whatever was chosen (a plugin
 * with a CLI can come later); the HTTP surface's port published on the host
 * only with the HTTP channel; and the services chosen plugins need. */
function renderCompose(name: string, hasHttp: boolean, services: Array<{ name: string; lines: string[] }>): string {
  const httpPort = hasHttp
    ? [
        "    # The HTTP surface, on the host: every route but its OpenAPI document needs a token.",
        "    ports:",
        '      - "${HTTP_SURFACE_PORT:-4100}:${HTTP_SURFACE_PORT:-4100}"',
      ]
    : [];
  return [
    "services:",
    "  mercury:",
    "    build: .",
    "    # Back up after a crash or a host reboot.",
    "    restart: unless-stopped",
    "    env_file:",
    "      - path: .env",
    "        required: false",
    "    volumes:",
    "      - wiki-vault:/app/wiki-vault",
    "      - mercury-data:/app/data",
    "      # The login of a plugin's CLI, on a volume so what the CLI writes back",
    "      # (refreshed tokens) survives a redeploy: see README.md.",
    "      - cli-credentials:/home/mercury/.config",
    ...httpPort,
    "    extra_hosts:",
    '      - "host.docker.internal:host-gateway"',
    "    depends_on:",
    "      - qdrant",
    ...services.map((s) => `      - ${s.name}`),
    "",
    "  qdrant:",
    "    image: qdrant/qdrant:v1",
    "    volumes:",
    "      - qdrant-data:/qdrant/storage",
    "",
    ...services.flatMap((s) => [...s.lines, ""]),
    "volumes:",
    "  wiki-vault:",
    `    name: ${name}_wiki-vault`,
    "  mercury-data:",
    `    name: ${name}_mercury-data`,
    "  qdrant-data:",
    `    name: ${name}_qdrant-data`,
    "  cli-credentials:",
    `    name: ${name}_cli-credentials`,
    "",
  ].join("\n");
}

/** The app's README: what it was scaffolded with and how to run it. */
function renderReadme(
  name: string,
  channels: CatalogEntry[],
  auth: CatalogEntry | undefined,
  tools: CatalogEntry[],
  directory: CatalogEntry | undefined,
  starter?: Starter,
): string {
  const list = (entries: CatalogEntry[]) => (entries.length > 0 ? entries.map((e) => e.id).join(", ") : "none");
  // What the app can't start without, named where the reader is about to start it.
  const required = [...channels, ...(auth ? [auth] : []), ...tools, ...(directory ? [directory] : [])]
    .flatMap((e) => e.env)
    .filter((v) => v.comment.startsWith("Required:"))
    .map((v) => `\`${v.name}\``);
  const requiredNote =
    required.length > 0 ? `\nBefore \`mfw start\`, fill in the variables the chosen pieces require: ${required.join(", ")}.\n` : "";
  return `# ${name}

A Mercury app, scaffolded by \`mfw create\`.

- Channels: ${list(channels)}
${auth ? `- Auth: ${auth.id}\n` : ""}- Tool plugins: ${list(tools)}
${directory ? `- Directory: ${directory.id}\n` : ""}
${starter ? `${starter.readme}\n` : ""}## Layout

- \`mercury.config.ts\`: what the app is made of (tool plugins, channels, how their lists read) and the assistant's persona: its name, who it is and how it answers. Edit them freely. Its \`model\` section is how the chat model generates (thinking, temperature, top_p, top_k), each value from \`.env\`: left empty, the model's own applies. Its \`version\` is the one in \`package.json\`, which the HTTP channel's \`GET /version\` shows to anyone, no token needed: Mercury never changes it, and a new one shows once the app is rebuilt. Remove the line to show none.
- \`locales/\`: the texts people see, one file per language the assistant speaks. \`en.json\` overrides the English ones; add \`it.json\` (and \`it\` to \`i18n.locales\` in the config) for Italian, \`i18n.defaultLocale\` for the language people get when they haven't picked one, \`i18n.timeZone\` (an IANA name such as \`Europe/Rome\`) for the time zone of whoever saved none and whose app says none. The app's own texts (a formatter rule's) are \`app.\` keys, written in English in \`en.json\` and translated in every other file. Mercury logs at startup the keys a file is missing.
- \`src/index.ts\`: the service (channels, crons). \`src/repl.ts\`: an interactive terminal for trying things out.
- \`plugins/\`: the app's own plugins, when it has any: each one a package in a folder of its own (\`plugins/<name>\`, a workspace), listed in \`dependencies\` as \`workspace:*\` and declared in \`mercury.config.ts\`. \`bun run test\` runs their tests.
- \`.env.example\`: every variable the app reads. Copy it to \`.env\` and fill it in.
- \`AGENTS.md\` and the \`mercury-plugin\` skill (\`.claude/skills/\`, \`.agents/skills/\`): what a coding assistant reads to work on the app and to write its plugins.

## Running it

\`mfw\` is Mercury's command-line tool. Install it once, globally (\`mfw upgrade\` keeps it current), or put \`bunx\` in front of every command instead (\`bunx mfw start\`):

\`\`\`bash
bun add -g @mercury-fw/cli
\`\`\`

Then, in the app:

\`\`\`bash
bun install
cp .env.example .env
mfw start
mfw repl
\`\`\`
${requiredNote}
\`bun install\` here gives your editor, \`bun run typecheck\` and the app's own \`mfw\` (the one a global \`mfw\` runs inside the app) the packages (tool plugins download their CLI binary as they install); the image installs its own copy when it builds. \`mfw start\` builds the image and starts the app with Qdrant in the background, \`mfw repl\` opens a terminal conversation with the assistant. \`mfw --help\` lists the rest: stopping and restarting, logs, a shell in the container, the wiki and the memory, and resetting them.
${renderHttpSection(channels, auth)}${CREDENTIALS_SECTION}`;
}

/** The README section on the HTTP surface, for an app with the HTTP channel
 * (and so its auth provider); nothing without it. */
function renderHttpSection(channels: CatalogEntry[], auth: CatalogEntry | undefined): string {
  if (!channels.some((c) => c.id === "http") || auth === undefined) return "";
  return `
## HTTP surface

The HTTP channel listens on \`http://<host>:4100\`, the port in \`HTTP_SURFACE_PORT\` (the compose file publishes whatever port it holds on the host). Every route but its OpenAPI document needs \`Authorization: Bearer <token>\`, and the auth provider, \`${auth.id}\` (\`${auth.package}\`), decides who the token belongs to: its variables are in the env example. If the provider can't load, the channel doesn't start and the logs say why.
`;
}

/** The README section on CLI credentials: how a plugin whose CLI keeps its
 * login in a folder gets it into the container. Generic on purpose: a CLI is
 * a feature of some plugins, from any author, not something to list here. */
const CREDENTIALS_SECTION = `
## CLI credentials

Some tool plugins run a CLI. When that CLI keeps its login in a folder under your home and reads it at runtime to authenticate, the plugin declares that folder and the commands that set it up (\`mercury.cliCredentials\` in its \`package.json\`: a folder under \`~/.config\`, or a path anywhere under the home), and the login is set up inside the app's container, on your terminal:

\`\`\`bash
mfw credentials setup <plugin>
mfw credentials check <plugin>
\`\`\`

\`<plugin>\` is the plugin's package or its CLI's folder; a name the app doesn't have lists the ones it has. \`setup\` runs the CLI's own setup in a one-off container, so it asks you for what it needs and writes the login straight onto the \`cli-credentials\` volume (mounted on \`~/.config\`: a folder declared elsewhere in the home lives under \`~/.config/mercury-home\`, and its usual place links there). What the CLI writes back afterwards, like a refreshed token, stays on the volume across redeploys. Nothing goes in \`.env\`, and nothing is carried from one machine to another: every environment sets up its own, development with its credentials, production with its own.

To log an identity out, the one Mercury runs as or, with \`--user\`, one person:

\`\`\`bash
mfw credentials reset <plugin> [--user <key>]
\`\`\`

A CLI that authenticates any other way isn't covered by this, and nothing guarantees it works in Mercury; neither does one that deletes its own folder and makes it again, since that replaces the link.
`;
