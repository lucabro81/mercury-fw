/// <reference path="./template.d.ts" />
/**
 * Turns what the app is made of (a template's packages and those added, each
 * a catalog entry, with what its package.json declares) into the new app's
 * files, as a `path → content` map, without touching the disk (`write.ts`
 * does that). The static files come from `template/` imported as text, so
 * they are bundled with the CLI; the config (with the persona), the manifest,
 * the env example, the compose file, the Dockerfile and the README are
 * generated from the packages, written in the catalog's order whatever order
 * they were chosen in: what isn't chosen isn't there.
 */
import { DEFAULT_PERSONA_TONE, assistantNameOf } from "@mercury-fw/core";
import { CATALOG, entryCapabilities, type CatalogEntry, type ConfigPart } from "./catalog.ts";
import type { PackageManifest } from "./manifests.ts";
import indexTs from "../template/src/index.ts.tpl" with { type: "text" };
import replTs from "../template/src/repl.ts.tpl" with { type: "text" };
import tsconfigJson from "../template/tsconfig.json.tpl" with { type: "text" };
import gitignore from "../template/gitignore.tpl" with { type: "text" };
import dockerignore from "../template/dockerignore.tpl" with { type: "text" };
import dockerfile from "../template/Dockerfile.tpl" with { type: "text" };
import { agentFiles } from "./agent-files.ts";
import { createSelection, type SelectionEntry } from "./selection.ts";
import { findTemplate, TEMPLATES, type Template } from "./templates.ts";

/** What the new app is made of. */
export type RenderInput = {
  name: string;
  assistantName: string;
  role: string;
  /** Catalog ids of every package the app is made of, its template's included. */
  packages: string[];
  /** The template it began from: its e2e test and README section. */
  template?: string;
  /** What each chosen package's package.json declares, by package name. */
  manifests: Map<string, PackageManifest>;
  /** The versions of what the app depends on besides its packages: the core, the CLI, the formatter. */
  versions: Record<string, string>;
};

/** One environment variable as the app's env example writes it: `value` is the example, empty when the deployer must fill it. */
export type EnvVar = { name: string; comment: string; value?: string };

/** An app name that is a valid unscoped npm name and a valid prefix for the
 * compose volume names. */
const APP_NAME = /^[a-z0-9][a-z0-9._-]*$/;
const APP_NAME_MAX = 214;

/** The variables first in every app's env example: the model's (its server, read by `@mercury-fw/provider-ollama`, then what the config reads), then the core's. */
export const CORE_ENV: EnvVar[] = [
  {
    name: "OLLAMA_HOST",
    comment: "The Ollama server the models run on. Ollama running on the Docker host is host.docker.internal.",
    value: "http://host.docker.internal:11434",
  },
  { name: "OLLAMA_MODEL", comment: "Chat model the assistant runs on" },
  { name: "OLLAMA_THINK", comment: "false for a chat model that doesn't support thinking (empty: on)" },
  { name: "OLLAMA_TEMPERATURE", comment: "The chat model's temperature, from 0 up (empty: the model's own)" },
  { name: "OLLAMA_TOP_P", comment: "The chat model's top_p, above 0 and at most 1 (empty: the model's own)" },
  { name: "OLLAMA_TOP_K", comment: "The chat model's top_k, a whole number from 1 up (empty: the model's own)" },
  { name: "OLLAMA_CAPACITY", comment: "How many requests the Ollama server serves at once, all its models together (empty: 1)" },
  {
    name: "OLLAMA_BACKGROUND_SLOTS",
    comment: "How many of those the work nobody waits on may take, below the capacity when it's above 1 (empty: 1)",
  },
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

/** The embedding model's variable, in the env example only when a package needs one. */
const EMBEDDING_ENV: EnvVar = { name: "OLLAMA_EMBEDDING_MODEL", comment: "Embedding model for the memory found by meaning", value: "nomic-embed-text" };

/** The compose file's own variable: which image the app's service runs. */
function imageEnv(name: string): EnvVar {
  return {
    name: "MERCURY_IMAGE",
    comment: `The image the compose file runs: empty, the one mfw start builds (${name}); on a server, the one pushed to a registry (registry.example.com/team/${name}:0.1.0)`,
  };
}

/** Above the config: the model server with its limits, and the turn model on it, each value from its env variable (#355, #383, #458). */
const MAIN_MODEL = [
  "/**",
  " * The Ollama server the models run on, at OLLAMA_HOST; its name is how the",
  " * logs call it. capacity is how many requests it serves at once, every model",
  " * on it counted, and backgroundSlots how many of them the work nobody waits",
  " * on may take: 1 each when left empty in .env.",
  " */",
  "const server = ollama({",
  '  name: "ollama",',
  '  capacity: envNumber("OLLAMA_CAPACITY"),',
  '  backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),',
  "});",
  "",
  "/**",
  " * The model the assistant runs on, from .env: a setting left empty is the",
  " * model's own (thinking stays on).",
  " */",
  "const main = server.model(process.env.OLLAMA_MODEL, {",
  '  think: envBoolean("OLLAMA_THINK", true),',
  '  temperature: envNumber("OLLAMA_TEMPERATURE"),',
  '  topP: envNumber("OLLAMA_TOP_P"),',
  '  topK: envNumber("OLLAMA_TOP_K"),',
  "});",
].join("\n");

/** The config's `models` section: the model of each of the core's roles, the embedding one only when a package needs it. */
function modelsSection(embedding: boolean): string {
  if (!embedding) {
    return [
      "  // The models it runs on, by role: the turns on `main`, and the work no one",
      "  // waits on too unless a `background` model is added here.",
      "  models: { turn: main },",
    ].join("\n");
  }
  return [
    "  // The models it runs on, by role: the turns on `main`, and the work no one",
    "  // waits on too unless a `background` model is added here; the memory",
    "  // found by meaning is embedded with `embedding`.",
    "  models: {",
    "    turn: main,",
    '    embedding: server.embedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),',
    "  },",
  ].join("\n");
}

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

/** What the plugins declared without a `const` of their own do, said above the config when they're there. */
const PLUGIN_NOTES: Record<string, string> = {
  archive: "`archive()` keeps every conversation as it was said, in the conversation store, so a person reopens and lists it",
  titles: "`titles()` names each one after its first turn",
  profile: "`profile()` lets the assistant save how each person wants to be called, their time zone and their language",
  corrections: "`corrections()` learns from a command that failed and the one that worked, and writes the rule in the wiki",
};

/** The entries whose `const` others refer to, declared first: the memory takes the wiki, the conversation the memory. */
const DECLARED_FIRST = ["wiki", "memory"];

/** Builds every file of the new app. Throws on an invalid app name, an empty
 * assistant name or role, an id the catalog doesn't have, packages that need
 * what none of them provides or clash, a template that isn't there, or a
 * package with no manifest or version. */
export function renderApp(input: RenderInput): Map<string, string> {
  const template = validate(input);
  const chosen = CATALOG.filter((e) => input.packages.includes(e.id));
  const has = (id: string) => input.packages.includes(id);
  const manifest = (e: CatalogEntry) => input.manifests.get(e.package)!;
  const embedding = chosen.some((e) => entryCapabilities(e, manifest(e).capabilities).needs.includes("embedding"));
  const credentials = chosen.some((e) => manifest(e).cliCredentials);
  const assistantName = input.assistantName.trim();

  return new Map([
    ...chosen.flatMap((e) => Object.entries(e.files ?? {})),
    ...agentFiles(input.name),
    ...(template?.e2e ? [[`e2e/${template.variantOf ?? template.id}.e2e.ts`, template.e2e] as [string, string]] : []),
    [".dockerignore", dockerignore],
    [".env.example", renderEnv(input.name, chosen, input.manifests, embedding)],
    [".gitignore", gitignore],
    ["Dockerfile", renderDockerfile(has("wiki"))],
    ["README.md", renderReadme(input.name, chosen, input.manifests, template, credentials)],
    ["docker-compose.yml", renderCompose(input.name, chosen, credentials)],
    ["locales/en.json", renderEnglish(chosen)],
    ["mercury.config.ts", renderConfig(assistantName, input.role, chosen, has, embedding)],
    ["package.json", renderPackageJson(input.name, chosen, input.manifests, input.versions)],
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

/** Rejects what would produce a broken app, naming what's wrong; the template, when there is one. */
function validate(input: RenderInput): Template | undefined {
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
  const problems = packagesProblems(input.packages, input.manifests);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  if (input.template === undefined) return undefined;
  const template = findTemplate(input.template);
  if (template === undefined) {
    throw new Error(`Unknown template "${input.template}" (valid: ${TEMPLATES.map((t) => t.id).join(", ")})`);
  }
  const missing = template.packages.filter((id) => !input.packages.includes(id));
  if (missing.length > 0) throw new Error(`The ${template.id} template needs ${missing.join(", ")}`);
  return template;
}

/** The packages of an app asked for as `ids` (`--packages`, a template's),
 * with what they need ticked as the list would, and what's wrong with them:
 * an id the catalog doesn't have, a package with no manifest, a need with
 * several providers and none chosen, a clash. */
export function resolvePackages(ids: string[], manifests: Map<string, PackageManifest>): { packages: string[]; problems: string[] } {
  const unknown = ids.filter((id) => !CATALOG.some((e) => e.id === id));
  if (unknown.length > 0) {
    return { packages: [], problems: unknown.map((id) => `Unknown package "${id}" (valid: ${CATALOG.map((e) => e.id).join(", ")})`) };
  }
  const missing = CATALOG.filter((e) => ids.includes(e.id) && !manifests.has(e.package)).map((e) => `No manifest known for ${e.package}`);
  if (missing.length > 0) return { packages: [], problems: missing };
  const selection = createSelection(selectionEntries(manifests));
  const problems = selection.pick(ids);
  return { packages: selection.chosen(), problems };
}

/** What's wrong with an app made of exactly `ids`: what `resolvePackages`
 * finds, and a package they need that isn't among them. None when it holds
 * together. */
export function packagesProblems(ids: string[], manifests: Map<string, PackageManifest>): string[] {
  const { problems } = resolvePackages(ids, manifests);
  if (problems.length > 0) return problems;
  const selection = createSelection(selectionEntries(manifests));
  selection.pick(ids);
  return selection
    .view()
    .rows.filter((r) => r.by === "selection" && !ids.includes(r.id))
    .map((r) => `${r.id} is needed by ${r.addedFor.join(", ")}: add it`);
}

/** The catalog's entries whose manifest is known, with what each needs and provides, for a selection. */
export function selectionEntries(manifests: Map<string, PackageManifest>): SelectionEntry[] {
  return CATALOG.filter((e) => manifests.has(e.package)).map((e) => ({ id: e.id, capabilities: entryCapabilities(e, manifests.get(e.package)!.capabilities) }));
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
function renderEnglish(chosen: CatalogEntry[]): string {
  const messages = Object.assign({}, ...chosen.map((t) => t.formatter?.messages ?? {})) as Record<string, string>;
  return Object.keys(messages).length === 0 ? "{}\n" : `${JSON.stringify(messages, null, 2)}\n`;
}

/** The imports of `parts`, one line per package in the order they first appear, its names merged. */
function importLines(parts: Array<{ entry: CatalogEntry; part: ConfigPart }>): string[] {
  const names = new Map<string, string[]>();
  for (const { entry, part } of parts) {
    part.imports.forEach((imp, i) => {
      const list = names.get(imp.package) ?? [];
      const own = i === 0 && imp.package === entry.package && entry.formatter ? `${imp.names}, type ${entry.formatter.displaysType}` : imp.names;
      for (const name of own.split(",").map((n) => n.trim())) if (!list.includes(name)) list.push(name);
      names.set(imp.package, list);
    });
  }
  return [...names].map(([pkg, list]) => `import { ${list.join(", ")} } from "${pkg}";`);
}

/** `mercury.config.ts`: imports, the assistant's name, the model, the
 * `const`s the chosen packages declare, the formatter helpers of the plugins
 * that have any, then the config with the persona and each chosen package
 * where it goes. */
function renderConfig(assistantName: string, role: string, chosen: CatalogEntry[], has: (id: string) => boolean, embedding: boolean): string {
  const parts = chosen.map((entry) => ({ entry, part: entry.config(has) }));
  const withRules = chosen.filter((t) => t.formatter);
  const imports = [
    'import { defineMercuryConfig, envBoolean, envNumber } from "@mercury-fw/core";',
    'import { ollama } from "@mercury-fw/provider-ollama";',
    'import en from "./locales/en.json";',
    'import pkg from "./package.json";',
    ...(withRules.length > 0 ? ['import { formatterPlugin, formatter } from "@mercury-fw/formatter";'] : []),
    ...importLines(parts),
  ];

  const rank = (id: string) => (DECLARED_FIRST.includes(id) ? DECLARED_FIRST.indexOf(id) : DECLARED_FIRST.length);
  const declarations = parts
    .filter((p) => p.part.declaration !== undefined)
    .sort((a, b) => rank(a.entry.id) - rank(b.entry.id))
    .map((p) => p.part.declaration!);
  const notes = chosen.filter((e) => PLUGIN_NOTES[e.id] !== undefined).map((e) => PLUGIN_NOTES[e.id]!);
  if (notes.length > 0) {
    declarations.push(["/*", ...wrapComment(`Also declared in \`plugins\`: ${notes.join("; ")}. Remove one to do without what it does.`), " */"].join("\n"));
  }

  const helpers = withRules.map((t) => `${t.formatter?.helpers}\n\n`).join("");
  const plugins = parts.filter((p) => p.part.plugin !== undefined).map(({ entry, part }) => renderPluginEntry(entry, part.plugin!));
  const pluginsSection = plugins.length === 0 ? "  plugins: []," : ["  plugins: [", ...plugins, "  ],"].join("\n");
  const channels = parts.flatMap((p) => (p.part.channel ? [p.part.channel] : []));
  const auth = parts.flatMap((p) => (p.part.auth ? [p.part.auth] : []));
  const directory = parts.find((p) => p.part.directory)?.part.directory;

  return [
    CONFIG_HEADER,
    ...imports,
    "",
    "/** The assistant's name: what the persona calls it, and every text the model reads. */",
    `const name = ${JSON.stringify(assistantName)};`,
    "",
    MAIN_MODEL,
    "",
    ...declarations.flatMap((d) => [d, ""]),
    `${helpers}export default defineMercuryConfig({`,
    ...renderPersona(role),
    pluginsSection,
    `  channels: [${channels.join(", ")}],`,
    ...(auth.length === 1 ? [`  auth: ${auth[0]},`] : auth.length > 1 ? [`  auth: [${auth.join(", ")}],`] : []),
    ...(directory ? [`  directory: ${directory},`] : []),
    ...parts.flatMap((p) => p.part.lines ?? []),
    modelsSection(embedding),
    ...contextSection(parts.map((p) => p.part)),
    "  i18n: { locales: { en } },",
    VERSION_COMMENT,
    "  version: pkg.version,",
    "});",
    "",
  ].join("\n");
}

/** `text` as the lines of a block comment, at most 78 columns. */
function wrapComment(text: string): string[] {
  const lines: string[] = [];
  let line = " *";
  for (const word of text.split(" ")) {
    if (line.length + word.length + 1 > 78) {
      lines.push(line);
      line = " *";
    }
    line += ` ${word}`;
  }
  return [...lines, line];
}

/** The config's `context`: the default profile, with the conversation and the layers the chosen packages keep; none when they keep neither. */
function contextSection(parts: ConfigPart[]): string[] {
  const conversation = parts.find((p) => p.conversation)?.conversation;
  const layers = parts.flatMap((p) => (p.layer ? [p.layer] : []));
  if (conversation === undefined && layers.length === 0) return [];
  const profile = [...(conversation ? [conversation] : []), `layers: [${layers.join(", ")}]`, "budget: { maxChars: 8000 }"];
  return [
    "  // What the model reads besides each message: the conversation the profile",
    "  // keeps (remove it here and from plugins to keep none, and each message is",
    "  // read alone), and the context layers of the plugins listed in `layers`.",
    `  context: { profiles: { default: { ${profile.join(", ")} } } },`,
  ];
}

/** One element of the config's `plugins` array: `value`, wrapped in the formatter when the entry has starting rules. */
function renderPluginEntry(entry: CatalogEntry, value: string): string {
  if (!entry.formatter) return `    ${value},`;
  return [
    "    formatterPlugin(",
    `      ${value},`,
    `      formatter<${entry.formatter.displaysType}>({`,
    ...entry.formatter.rules.map((r) => `        ${r}`),
    "      }),",
    "    ),",
  ].join("\n");
}

/** `package.json`: the core and the Ollama provider its models are declared with, each chosen package at its manifest's version,
 * the formatter when a plugin is wrapped in it, and the packages trusted to
 * run their install scripts (a CLI plugin downloads its CLI). */
function renderPackageJson(name: string, chosen: CatalogEntry[], manifests: Map<string, PackageManifest>, versions: Record<string, string>): string {
  const known = (pkg: string): string => {
    const version = manifests.get(pkg)?.version ?? versions[pkg];
    if (version === undefined) throw new Error(`No version known for ${pkg}`);
    return version;
  };
  const packages = [...new Set(["@mercury-fw/core", "@mercury-fw/provider-ollama", ...chosen.filter((e) => !e.dev).map((e) => e.package), ...(chosen.some((e) => e.formatter) ? ["@mercury-fw/formatter"] : [])])];
  const dependencies: Record<string, string> = {};
  for (const pkg of packages.sort()) dependencies[pkg] = `^${known(pkg)}`;
  // The CLI in the app itself, at the framework's version: a global `mfw`
  // hands the app's commands over to it.
  const devDependencies: Record<string, string> = {};
  for (const pkg of ["@mercury-fw/cli", ...chosen.filter((e) => e.dev).map((e) => e.package)].sort()) devDependencies[pkg] = `^${known(pkg)}`;
  const manifest: Record<string, unknown> = {
    name,
    version: "0.1.0",
    type: "module",
    private: true,
    // The app's own plugins, each a package of its own under plugins/.
    workspaces: ["plugins/*"],
    scripts: { start: "bun src/index.ts", repl: "bun src/repl.ts", typecheck: "tsc --noEmit", test: "bun test" },
    dependencies,
    devDependencies: { ...devDependencies, "@types/bun": "^1.4.2", typescript: "^6.0.3" },
  };
  const trusted = [...new Set(chosen.flatMap((e) => e.trusts ?? []))];
  if (trusted.length > 0) {
    manifest.trustedDependencies = trusted.sort();
  }
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The env example: the core's variables (the embedding model's when a
 * package needs one), the compose file's image, then a section per chosen
 * package declaring any variable, as its package.json words it. */
function renderEnv(name: string, chosen: CatalogEntry[], manifests: Map<string, PackageManifest>, embedding: boolean): string {
  const block = (vars: EnvVar[]) => vars.map((v) => `# ${v.comment}\n${v.name}=${v.value ?? ""}`).join("\n");
  const at = CORE_ENV.findIndex((v) => v.name === "MERCURY_DATA_PATH");
  const core = embedding ? [...CORE_ENV.slice(0, at), EMBEDDING_ENV, ...CORE_ENV.slice(at)] : CORE_ENV;
  const sections = [block(core), block([imageEnv(name)])];
  const seen = new Set<string>();
  for (const entry of chosen) {
    if (seen.has(entry.package)) continue;
    seen.add(entry.package);
    const vars = manifests
      .get(entry.package)!
      .env.map((v): EnvVar => ({ name: v.name, comment: v.required ? `Required: ${v.description}` : v.description, ...(v.example ? { value: v.example } : {}) }));
    if (vars.length > 0) sections.push(`# --- ${entry.id}\n${block(vars)}`);
  }
  return `${sections.join("\n\n")}\n`;
}

/** The Dockerfile: git and the vault's mount point only with the wiki, whose vault is a git repository. */
function renderDockerfile(wiki: boolean): string {
  if (wiki) return dockerfile;
  return dockerfile
    .replace("# git: the wiki vault is a git repository Mercury initializes at startup.\n", "")
    .replace("ca-certificates git", "ca-certificates")
    .replace("mkdir -p /app/wiki-vault /app/data", "mkdir -p /app/data")
    .replace("chown mercury:mercury /app/wiki-vault /app/data", "chown mercury:mercury /app/data");
}

/** `docker-compose.yml`: the app, built here or pulled (`MERCURY_IMAGE`), with
 * Mercury's data volume, the volumes and services the chosen packages bring,
 * the CLI credentials volume when a package keeps a CLI login, and the HTTP
 * surface's port with the HTTP channel. Volume names are prefixed by the
 * app's name. */
function renderCompose(name: string, chosen: CatalogEntry[], credentials: boolean): string {
  const volumes: Array<{ name: string; mount?: string }> = [{ name: "mercury-data", mount: "/app/data" }, ...chosen.flatMap((e) => e.volumes ?? [])];
  if (credentials) volumes.push({ name: "cli-credentials", mount: "/home/mercury/.config" });
  const services = chosen.flatMap((e) => (e.service ? [e.service] : []));
  const mounts = volumes.flatMap((v) => {
    if (v.mount === undefined) return [];
    const line = `      - ${v.name}:${v.mount}`;
    return v.name === "cli-credentials"
      ? ["      # The login of a plugin's CLI, on a volume so what the CLI writes back", "      # (refreshed tokens) survives a redeploy: see README.md.", line]
      : [line];
  });
  return [
    "services:",
    "  mercury:",
    "    build: .",
    "    # The image mfw start builds; on a server, MERCURY_IMAGE names the one to",
    "    # pull from a registry (docker compose pull, then up -d --no-build).",
    `    image: \${MERCURY_IMAGE:-${name}}`,
    "    # Back up after a crash or a host reboot.",
    "    restart: unless-stopped",
    "    env_file:",
    "      - path: .env",
    "        required: false",
    "    volumes:",
    ...mounts,
    ...chosen.flatMap((e) => e.appServiceLines ?? []),
    "    extra_hosts:",
    '      - "host.docker.internal:host-gateway"',
    ...(services.length > 0 ? ["    depends_on:", ...services.map((s) => `      - ${s.name}`)] : []),
    "",
    ...services.flatMap((s) => [...s.lines, ""]),
    "volumes:",
    ...volumes.flatMap((v) => [`  ${v.name}:`, `    name: ${name}_${v.name}`]),
    "",
  ].join("\n");
}

/** The README's lines naming what the app is made of, by group. */
const README_GROUPS = [
  ["Channels", "channels"],
  ["Auth", "auth"],
  ["Directory", "directories"],
  ["Tools", "tools"],
  ["Memory and context", "memory"],
  ["Stores", "stores"],
  ["Traces", "traces"],
  ["Development", "dev"],
] as const;

/** The app's README: what it was made of and how to run it. */
function renderReadme(name: string, chosen: CatalogEntry[], manifests: Map<string, PackageManifest>, template: Template | undefined, credentials: boolean): string {
  const lines = README_GROUPS.flatMap(([label, group]) => {
    const ids = chosen.filter((e) => e.group === group).map((e) => e.id);
    return ids.length > 0 ? [`- ${label}: ${ids.join(", ")}`] : [];
  });
  // What the app can't start without, named where the reader is about to start it.
  const required = [...new Set(chosen.map((e) => e.package))]
    .flatMap((pkg) => manifests.get(pkg)!.env)
    .filter((v) => v.required)
    .map((v) => `\`${v.name}\``);
  const requiredNote =
    required.length > 0 ? `\nBefore \`mfw start\`, fill in the variables the chosen pieces require: ${required.join(", ")}.\n` : "";
  const qdrant = chosen.some((e) => e.id === "store-qdrant");
  return `# ${name}

A Mercury app, scaffolded by \`mfw create\`${template ? ` from the \`${template.id}\` template` : ""}.

${lines.join("\n")}

${template?.readme ? `${template.readme}\n` : ""}## Layout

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
\`bun install\` here gives your editor, \`bun run typecheck\` and the app's own \`mfw\` (the one a global \`mfw\` runs inside the app) the packages (tool plugins download their CLI binary as they install); the image installs its own copy when it builds. \`mfw start\` builds the image and starts the app${qdrant ? " with Qdrant" : ""} in the background, \`mfw repl\` opens a terminal conversation with the assistant. \`mfw --help\` lists the rest: stopping and restarting, logs, a shell in the container, and the commands the app's packages bring.
${renderHttpSection(chosen)}${credentials ? CREDENTIALS_SECTION : ""}`;
}

/** The README section on the HTTP surface, for an app with the HTTP channel
 * (and so its auth providers); nothing without it. */
function renderHttpSection(chosen: CatalogEntry[]): string {
  const auth = chosen.filter((e) => e.group === "auth");
  if (!chosen.some((e) => e.id === "channel-http") || auth.length === 0) return "";
  const several = auth.length > 1;
  const providers = auth.map((a) => `\`${a.id}\``).join(" and ");
  return `
## HTTP surface

The HTTP channel listens on \`http://<host>:4100\`, the port in \`HTTP_SURFACE_PORT\` (the compose file publishes whatever port it holds on the host). Every route but its OpenAPI document needs \`Authorization: Bearer <token>\`, and the auth ${several ? "providers" : "provider"}, ${providers}, ${several ? "decide" : "decides"} who the token belongs to: ${several ? "their" : "its"} variables are in the env example. If ${several ? "none of them" : "the provider"} can load, the channel doesn't start and the logs say why.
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
