/**
 * `renderApp` turns what the app is made of (a template's packages and those
 * added, with what each package.json declares) into the new app's files, with
 * no I/O. The generated config, manifest, env example, compose file and
 * Dockerfile are compared byte-exact against goldens for the templates and a
 * custom selection; the rest is checked for what depends on the packages.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PERSONA_TONE } from "@mercury-fw/core";
import { CATALOG } from "./catalog.ts";
import { readManifest, type PackageManifest } from "./manifests.ts";
import { packagesProblems, renderApp, resolvePackages, type RenderInput } from "./render.ts";
import { findTemplate } from "./templates.ts";

const golden = (name: string): string => readFileSync(new URL(`./__fixtures__/render/${name}.golden`, import.meta.url), "utf-8");

/** What every package in the repo declares, at version 0.1.0. */
function repoManifests(): Map<string, PackageManifest> {
  const root = join(import.meta.dir, "../../../packages");
  const manifests = new Map<string, PackageManifest>();
  for (const bucket of readdirSync(root)) {
    for (const dir of readdirSync(join(root, bucket))) {
      const file = join(root, bucket, dir, "package.json");
      if (!existsSync(file)) continue;
      const manifest = readManifest(JSON.parse(readFileSync(file, "utf8")));
      manifests.set(manifest.name, { ...manifest, version: "0.1.0" });
    }
  }
  return manifests;
}

const manifests = repoManifests();
const versions = { "@mercury-fw/cli": "0.1.0", "@mercury-fw/core": "0.1.0", "@mercury-fw/formatter": "0.1.0", "@mercury-fw/provider-ollama": "0.1.0" };

const input = (over: Partial<RenderInput> = {}): RenderInput => ({
  name: "demo",
  assistantName: "Mercury",
  role: "an internal assistant",
  packages: [],
  manifests,
  versions,
  ...over,
});

/** The app a template makes, with `extra` packages added. */
const fromTemplate = (id: string, extra: string[] = [], over: Partial<RenderInput> = {}): RenderInput => {
  const template = findTemplate(id)!;
  return input({ packages: [...template.packages, ...extra], template: id, ...(template.role ? { role: template.role } : {}), ...over });
};

const EMPTY = input();
const MINIMAL = fromTemplate("minimal");
const CONVERSATIONAL = fromTemplate("conversational");
const COMPLETE = fromTemplate("complete");
const WEB = fromTemplate("web-researcher");
const CUSTOM = fromTemplate("minimal", ["plugin-jira", "directory-static"]);
const FULL = input({
  // Everything but the second choice of what an app has one of (its directory, its conversation) and of its auth.
  packages: CATALOG.filter((e) => !["directory-static", "auth-static", "context-files"].includes(e.id)).map((e) => e.id),
});

/** Every file the app has, whatever it's made of. */
const ALWAYS = [
  ".agents/skills/mercury-plugin/SKILL.md",
  ".claude/skills/mercury-plugin/SKILL.md",
  ".dockerignore",
  ".env.example",
  ".gitignore",
  "AGENTS.md",
  "Dockerfile",
  "README.md",
  "docker-compose.yml",
  "locales/en.json",
  "mercury.config.ts",
  "package.json",
  "src/index.ts",
  "src/repl.ts",
  "tsconfig.json",
];

describe("renderApp: files", () => {
  test("the same set of files whatever was chosen, plus a template's e2e test and what a package brings", () => {
    for (const choice of [EMPTY, MINIMAL, CONVERSATIONAL, COMPLETE, CUSTOM]) expect([...renderApp(choice).keys()].sort()).toEqual(ALWAYS);
    expect([...renderApp(WEB).keys()].sort()).toEqual([...ALWAYS, "e2e/web-researcher.e2e.ts", "searxng/settings.yml"].sort());
  });

  test("every file ends with exactly one newline", () => {
    for (const choice of [EMPTY, MINIMAL, FULL]) {
      for (const [path, content] of renderApp(choice)) {
        expect(content.endsWith("\n"), path).toBe(true);
        expect(content.endsWith("\n\n"), path).toBe(false);
      }
    }
  });
});

describe("renderApp: the templates' goldens", () => {
  test.each([
    ["minimal", MINIMAL],
    ["conversational", CONVERSATIONAL],
    ["complete", COMPLETE],
    ["web-researcher", WEB],
    ["complete-context-files", fromTemplate("complete-context-files")],
    ["custom", CUSTOM],
  ] as const)("%s: config, compose, env example, package.json and Dockerfile", (name, choice) => {
    const app = renderApp(choice);
    expect(app.get("mercury.config.ts")).toBe(golden(`${name}.mercury.config.ts`));
    expect(app.get("docker-compose.yml")).toBe(golden(`${name}.docker-compose.yml`));
    expect(app.get(".env.example")).toBe(golden(`${name}.env-example`));
    expect(app.get("package.json")).toBe(golden(`${name}.package.json`));
    expect(app.get("Dockerfile")).toBe(golden(name === "minimal" || name === "conversational" || name === "custom" ? "no-wiki.Dockerfile" : "wiki.Dockerfile"));
  });

  test("written in the catalog's order, whatever order the packages were chosen in", () => {
    const shuffled = input({ ...COMPLETE, packages: [...COMPLETE.packages].reverse() });
    expect(renderApp(shuffled).get("mercury.config.ts")).toBe(renderApp(COMPLETE).get("mercury.config.ts"));
  });
});

describe("renderApp: Dockerfile", () => {
  // #131: mfw local-packages puts tarballs in .packs/, which the image needs
  // before bun install, and git doesn't.
  test("copies .packs/ before installing, and git ignores it with the e2e results", () => {
    const dockerfile = renderApp(MINIMAL).get("Dockerfile") ?? "";
    const packs = dockerfile.indexOf("COPY --chown=mercury:mercury .pack[s] ./.packs/\n");
    expect(packs).toBeGreaterThan(-1);
    expect(packs).toBeLessThan(dockerfile.indexOf("RUN bun install --production"));
    const gitignore = renderApp(MINIMAL).get(".gitignore") ?? "";
    expect(gitignore.split("\n")).toEqual(expect.arrayContaining([".packs/", "e2e/results/", "bench/models.ts"]));
  });

  // #147: a local plugin is a workspace under plugins/, there before bun install.
  test("copies plugins/ before installing", () => {
    expect(renderApp(MINIMAL).get("Dockerfile")).toContain("COPY --chown=mercury:mercury plugin[s] ./plugins/\nRUN bun install --production");
  });

  // #147 + #337: a workspace plugin's binaries are looked for in plugins/ too;
  // -L follows Bun's isolated linker's symlinks into .bun/.
  test("puts on PATH the binaries of the framework's packages and of the app's plugins", () => {
    expect(renderApp(MINIMAL).get("Dockerfile")).toContain(
      "RUN mkdir -p /app/plugins \\\n  && find -L /app/node_modules/@mercury-fw /app/plugins -mindepth 3 -maxdepth 3 -path '*/bin/*' -type f -exec ln -sf {} /usr/local/bin/ \\;\n",
    );
  });

  // #147: a plugin's own node_modules and the binaries its postinstall wrote
  // on the host stay out of the build context and of git.
  test("leaves every node_modules and the plugins' downloaded binaries out of the build context and of git", () => {
    const lines = (renderApp(MINIMAL).get(".dockerignore") ?? "").split("\n");
    expect(lines).toContain("**/node_modules");
    expect(lines).toContain("plugins/*/bin");
    expect(lines).not.toContain("node_modules");
    expect((renderApp(MINIMAL).get(".gitignore") ?? "").split("\n")).toContain("plugins/*/bin");
  });

  // #271: the persona is in the config, there are no persona files to copy.
  test("copies the config and the sources, nothing for a persona", () => {
    const dockerfile = renderApp(MINIMAL).get("Dockerfile") ?? "";
    expect(dockerfile).toContain(
      "COPY --chown=mercury:mercury mercury.config.ts ./\nCOPY --chown=mercury:mercury locales ./locales\nCOPY --chown=mercury:mercury src ./src\n",
    );
    expect(dockerfile).not.toContain("persona");
    expect(dockerfile).not.toContain("bunfig.toml");
  });

  test("git and the vault's mount point only with the wiki, whose vault is a git repository", () => {
    const without = renderApp(MINIMAL).get("Dockerfile") ?? "";
    expect(without).toContain("apt-get install -y --no-install-recommends ca-certificates \\\n");
    expect(without).not.toContain("wiki");
    const withWiki = renderApp(COMPLETE).get("Dockerfile") ?? "";
    expect(withWiki).toContain("ca-certificates git");
    expect(withWiki).toContain("mkdir -p /app/wiki-vault /app/data");
  });
});

// #279: a new app has the place for its languages from the start.
describe("renderApp: languages", () => {
  test("an empty English file, the config's i18n reading it, the image copying the folder", () => {
    const app = renderApp(MINIMAL);
    expect(app.get("locales/en.json")).toBe("{}\n");
    const config = app.get("mercury.config.ts")!;
    expect(config).toContain('import en from "./locales/en.json";');
    expect(config).toContain("  i18n: { locales: { en } },");
    expect(app.get("Dockerfile")).toContain("COPY --chown=mercury:mercury locales ./locales\n");
    expect(app.get("README.md")).toContain("`locales/`");
  });

  // Review of #280: a starting formatter rule's texts are the app's own.
  test("a starting formatter rule's texts are the app's, in its English file", () => {
    const app = renderApp(CUSTOM);
    expect(JSON.parse(app.get("locales/en.json")!)).toEqual({ "app.jira.no-issues": "No matching issues." });
    expect(app.get("mercury.config.ts")).toContain('"issue-list": { item: jiraIssueLine, empty: (t) => t("app.jira.no-issues") },');
  });

  test("the terminal gets the app's texts", () => {
    expect(renderApp(MINIMAL).get("src/repl.ts")).toContain("  texts: app.texts,\n");
  });

  // #456: the terminal's context indicator asks the app, which asks the turn model's provider: no Ollama address in the app's code.
  test("the terminal gets the turn model's context window from the app", () => {
    const repl = renderApp(MINIMAL).get("src/repl.ts")!;
    expect(repl).toContain("  contextWindow: app.contextWindow,\n");
    expect(repl).not.toContain("ollama");
  });
});

describe("renderApp: mercury.config.ts", () => {
  test("nothing chosen: no plugins, no channels, no context, no stores, no traces", () => {
    const config = renderApp(EMPTY).get("mercury.config.ts")!;
    expect(config).toContain("  plugins: [],\n  channels: [],\n");
    for (const absent of ["context:", "vectorIndex", "conversationStore", "traces:", "auth:", "server.embedding"]) expect(config).not.toContain(absent);
  });

  // #358: every new app declares its package.json's version, which /version shows; #360: no advice on moving it.
  test("declares the app's version from its package.json, whatever was chosen, with no advice on moving it", () => {
    for (const chosen of [EMPTY, MINIMAL, COMPLETE]) {
      const config = renderApp(chosen).get("mercury.config.ts") ?? "";
      expect(config).toContain('import pkg from "./package.json";\n');
      expect(config).toContain(
        [
          "  // The app's version, from package.json: GET /version shows it next to the",
          "  // framework's, to anyone (no token). Mercury never changes it, and a new",
          "  // one shows once the app is rebuilt. Remove this line to show none.",
          "  version: pkg.version,",
          "});",
        ].join("\n"),
      );
    }
  });

  // #383: the turn model from the env, by role.
  test("declares the turn model from the env, by role", () => {
    const config = renderApp(MINIMAL).get("mercury.config.ts") ?? "";
    expect(config).toContain(
      [
        "const main = server.model(process.env.OLLAMA_MODEL, {",
        '  think: envBoolean("OLLAMA_THINK", true),',
        '  temperature: envNumber("OLLAMA_TEMPERATURE"),',
        '  topP: envNumber("OLLAMA_TOP_P"),',
        '  topK: envNumber("OLLAMA_TOP_K"),',
        "});",
      ].join("\n"),
    );
  });

  // #458: the capacity is the server's, declared once for every model on it.
  test("declares the model server once, named, with its limits from the env", () => {
    const config = renderApp(COMPLETE).get("mercury.config.ts") ?? "";
    expect(config).toContain(
      ["const server = ollama({", '  name: "ollama",', '  capacity: envNumber("OLLAMA_CAPACITY"),', '  backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),', "});"].join("\n"),
    );
    expect(config.match(/ollama\(/g)).toHaveLength(1);
  });

  test("an embedding model only when a package needs one", () => {
    const minimal = renderApp(MINIMAL);
    expect(minimal.get("mercury.config.ts")).toContain("  models: { turn: main },\n");
    expect(minimal.get("mercury.config.ts")).toContain('import { defineMercuryConfig, envBoolean, envNumber } from "@mercury-fw/core";\n');
    expect(minimal.get("mercury.config.ts")).toContain('import { ollama } from "@mercury-fw/provider-ollama";\n');
    expect(minimal.get(".env.example")).not.toContain("OLLAMA_EMBEDDING_MODEL");
    const complete = renderApp(COMPLETE);
    expect(complete.get("mercury.config.ts")).toContain('import { ollama } from "@mercury-fw/provider-ollama";\n');
    expect(complete.get("mercury.config.ts")).toContain('    embedding: server.embedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),\n');
    expect(complete.get(".env.example")).toContain("\nOLLAMA_EMBEDDING_MODEL=nomic-embed-text\n");
  });

  test("the conversation alone: the profile keeps it, and it never reopens one, since there's no store", () => {
    const config = renderApp(CONVERSATIONAL).get("mercury.config.ts") ?? "";
    expect(config).toContain("const conversation = conversationWindow({ reopen: false });\n");
    // A profile always lists its layers, none here: the config's type requires the field.
    expect(config).toContain("  context: { profiles: { default: { conversation, layers: [], budget: { maxChars: 8000 } } } },\n");
  });

  test("context-files alone: the profile keeps it as its conversation, never reopening one without a store", () => {
    const config = renderApp(fromTemplate("minimal", ["context-files"])).get("mercury.config.ts") ?? "";
    expect(config).toContain('import { contextFiles } from "@mercury-fw/context-files";\n');
    expect(config).toContain("const conversation = contextFiles({ reopen: false });\n");
    expect(config).toContain("  context: { profiles: { default: { conversation, layers: [], budget: { maxChars: 8000 } } } },\n");
    expect(config).not.toContain("conversationWindow");
  });

  test("several auth providers are a list", () => {
    const config = renderApp(input({ packages: ["channel-http", "auth-oidc", "auth-static"] })).get("mercury.config.ts") ?? "";
    expect(config).toContain("  auth: [oidcAuth, staticAuth],\n");
  });

  test("a package chosen twice is imported and declared once", () => {
    const config = renderApp(input({ packages: ["plugin-bitbucket", "plugin-bitbucket"] })).get("mercury.config.ts") ?? "";
    expect(config.split('from "@mercury-fw/plugin-bitbucket"').length - 1).toBe(1);
    expect(config).toContain("  plugins: [\n    bitbucketPlugin,\n  ],\n");
  });

  // #348: Confluence hands over two lists, so its plugin is wrapped with a
  // starting rule for each, and their empty texts are the app's.
  test("confluence: wrapped in the formatter with a rule for each of its lists", () => {
    const app = renderApp(input({ packages: ["plugin-confluence"] }));
    const config = app.get("mercury.config.ts") ?? "";
    expect(config).toContain('import { confluencePlugin, type ConfluenceDisplays } from "@mercury-fw/plugin-confluence";\n');
    expect(config).toContain(
      [
        "    formatterPlugin(",
        "      confluencePlugin,",
        "      formatter<ConfluenceDisplays>({",
        '        "page-list": { item: confluencePageLine, empty: (t) => t("app.confluence.no-pages") },',
        '        "child-pages": { item: confluenceChildLine, empty: (t) => t("app.confluence.no-children") },',
        "      }),",
        "    ),",
      ].join("\n"),
    );
    expect(JSON.parse(app.get("locales/en.json")!)).toEqual({
      "app.confluence.no-pages": "No matching pages.",
      "app.confluence.no-children": "This page has no child pages.",
    });
    expect(JSON.parse(app.get("package.json")!).trustedDependencies).toEqual(["@mercury-fw/plugin-confluence"]);
  });

  test("without a plugin that hands over lists there is no formatter at all", () => {
    const app = renderApp(input({ packages: ["plugin-bitbucket"] }));
    expect(app.get("mercury.config.ts")).not.toContain("formatter");
    expect(JSON.parse(app.get("package.json")!).dependencies["@mercury-fw/formatter"]).toBeUndefined();
  });
});

describe("renderApp: a template", () => {
  test("adds its e2e test and its README section", () => {
    const files = renderApp(fromTemplate("jira-assistant"));
    expect(files.get("e2e/jira-assistant.e2e.ts")).toBe(findTemplate("jira-assistant")!.e2e!);
    expect(files.get("README.md")).toContain(`\n${findTemplate("jira-assistant")!.readme}\n## Layout\n`);
    expect(files.get("README.md")).toContain("A Mercury app, scaffolded by `mfw create` from the `jira-assistant` template.\n");
  });

  test("a variant brings its base's e2e test under the base's name, the one its README section cites", () => {
    const files = renderApp(fromTemplate("web-researcher-context-files"));
    expect(files.get("e2e/web-researcher.e2e.ts")).toBe(findTemplate("web-researcher")!.e2e!);
    expect([...files.keys()].filter((path) => path.startsWith("e2e/"))).toEqual(["e2e/web-researcher.e2e.ts"]);
    expect(files.get("README.md")).toContain("A Mercury app, scaffolded by `mfw create` from the `web-researcher-context-files` template.\n");
    expect(files.get("README.md")).toContain("`mfw e2e e2e/web-researcher.e2e.ts`");
  });

  test("the config is what its packages and role render, as without it", () => {
    const { template: _, ...plain } = fromTemplate("jira-assistant");
    expect(renderApp(fromTemplate("jira-assistant")).get("mercury.config.ts")).toBe(renderApp(plain).get("mercury.config.ts"));
  });

  test("its role is the identity", () => {
    const role = findTemplate("web-researcher")!.role!;
    expect(renderApp(WEB).get("mercury.config.ts")).toContain(`    identity: \`You are \${name}, ${role}.\`,\n`);
  });

  test("refuses a template there's none of, naming the ones there are", () => {
    expect(() => renderApp(input({ template: "slack-bot" }))).toThrow(
      'Unknown template "slack-bot" (valid: minimal, conversational, complete, complete-context-files, knowledge-base, knowledge-base-context-files, jira-assistant, jira-assistant-context-files, web-researcher, web-researcher-context-files)',
    );
  });

  test("refuses a template without its packages", () => {
    expect(() => renderApp(input({ packages: ["channel-http", "auth-oidc"], template: "minimal" }))).toThrow("The minimal template needs auth-static");
  });
});

describe("renderApp: package.json", () => {
  // #147: the app's own plugins are workspaces under plugins/, and the app runs their tests.
  test("whatever was chosen, plugins/* as workspaces and a test script", () => {
    for (const choice of [EMPTY, MINIMAL, COMPLETE]) {
      const pkg = JSON.parse(renderApp(choice).get("package.json") ?? "");
      expect(pkg.workspaces).toEqual(["plugins/*"]);
      expect(pkg.scripts.test).toBe("bun test");
    }
  });

  // #456: the models are declared on provider-ollama's server, so every app depends on it.
  test("nothing chosen: only the core and the Ollama provider, no trustedDependencies", () => {
    const pkg = JSON.parse(renderApp(EMPTY).get("package.json") ?? "");
    expect(pkg.dependencies).toEqual({ "@mercury-fw/core": "^0.1.0", "@mercury-fw/provider-ollama": "^0.1.0" });
    expect(pkg.trustedDependencies).toBeUndefined();
  });

  test("what only the development uses goes in devDependencies, out of the config and the image's install", () => {
    const files = renderApp(input({ packages: ["model-bench", "bench-jira"] }));
    const pkg = JSON.parse(files.get("package.json") ?? "");
    expect(pkg.dependencies).toEqual({ "@mercury-fw/core": "^0.1.0", "@mercury-fw/provider-ollama": "^0.1.0" });
    expect(pkg.devDependencies).toMatchObject({ "@mercury-fw/bench-jira": "^0.1.0", "@mercury-fw/cli": "^0.1.0", "@mercury-fw/model-bench": "^0.1.0" });
    expect(Object.keys(pkg.devDependencies)).toEqual([...Object.keys(pkg.devDependencies)].sort());
    expect(pkg.trustedDependencies).toBeUndefined();
    expect(files.get("mercury.config.ts")).toBe(renderApp(EMPTY).get("mercury.config.ts")!);
    expect(files.get("README.md")).toContain("- Development: model-bench, bench-jira");
  });

  test("each package at the version its manifest says", () => {
    const bumped = new Map(manifests);
    bumped.set("@mercury-fw/plugin-jira", { ...manifests.get("@mercury-fw/plugin-jira")!, version: "0.9.1" });
    const pkg = JSON.parse(renderApp(input({ packages: ["plugin-jira"], manifests: bumped })).get("package.json") ?? "");
    expect(pkg.dependencies["@mercury-fw/plugin-jira"]).toBe("^0.9.1");
  });

  // Regression (#94): a Google Chat app's install reported protobufjs's
  // postinstall as blocked, since only the tool plugins were trusted.
  test("every CLI plugin is trusted (it downloads its CLI at install), plus protobufjs for Google Chat", () => {
    expect(JSON.parse(renderApp(FULL).get("package.json") ?? "").trustedDependencies).toEqual([
      "@mercury-fw/plugin-atlassian-admin",
      "@mercury-fw/plugin-bitbucket",
      "@mercury-fw/plugin-confluence",
      "@mercury-fw/plugin-jira",
      "@mercury-fw/plugin-web-search",
      "@mercury-fw/plugin-zitadel",
      "protobufjs",
    ]);
    expect(JSON.parse(renderApp(input({ packages: ["channel-google-chat"] })).get("package.json") ?? "").trustedDependencies).toEqual(["protobufjs"]);
  });

  test("the core or the CLI with no known version fails instead of writing a broken range", () => {
    expect(() => renderApp(input({ versions: { "@mercury-fw/core": "0.1.0" } }))).toThrow("No version known for @mercury-fw/cli");
  });
});

describe("renderApp: .env.example", () => {
  test("nothing chosen: the core's variables and the image, nothing else", () => {
    const env = renderApp(EMPTY).get(".env.example") ?? "";
    expect(env).toContain("OLLAMA_HOST=");
    expect(env).toContain("\nMERCURY_IMAGE=\n");
    expect(env).not.toContain("# ---");
    expect(env).not.toContain("QDRANT_URL");
    expect(env).not.toContain("WIKI_VAULT_PATH");
  });

  test("each package's variables as its package.json words them, a package once", () => {
    const env = renderApp(input({ packages: ["plugin-zitadel", "zitadel-directory"] })).get(".env.example") ?? "";
    expect(env.split("ZITADEL_PROJECT_ID=").length - 1).toBe(1);
    // Under the first of the package's entries, in the catalog's order.
    expect(env).toContain("# --- zitadel-directory\n# Required: the ZITADEL project whose roles count\n");
  });

  // #174: a CLI's login never travels in the env file.
  test("no CLI credentials in the env file", () => {
    const env = renderApp(FULL).get(".env.example") ?? "";
    expect(env).not.toContain("CONFIG_TAR_B64");
    expect(env).not.toContain("# --- plugin-bitbucket");
  });
});

describe("renderApp: docker-compose.yml", () => {
  test("one compose for development and production: built here, or pulled as MERCURY_IMAGE", () => {
    const compose = renderApp(MINIMAL).get("docker-compose.yml") ?? "";
    expect(compose).toContain("    build: .\n");
    expect(compose).toContain("    image: ${MERCURY_IMAGE:-demo}\n");
  });

  test("only Mercury's data volume, no service, no CLI credentials, without packages that bring them", () => {
    const compose = renderApp(MINIMAL).get("docker-compose.yml") ?? "";
    expect(compose).toContain("      - mercury-data:/app/data\n");
    for (const absent of ["qdrant", "wiki-vault", "cli-credentials", "depends_on"]) expect(compose).not.toContain(absent);
  });

  test("a package keeping a CLI login brings the credentials volume", () => {
    const compose = renderApp(CUSTOM).get("docker-compose.yml") ?? "";
    expect(compose).toContain("      - cli-credentials:/home/mercury/.config\n");
    expect(compose).toContain("name: demo_cli-credentials");
  });

  // Regression (#105): the HTTP surface listened inside the container only.
  test("HTTP channel: the service publishes HTTP_SURFACE_PORT (4100 when unset) on the host", () => {
    expect(renderApp(MINIMAL).get("docker-compose.yml")).toContain(['    ports:', '      - "${HTTP_SURFACE_PORT:-4100}:${HTTP_SURFACE_PORT:-4100}"'].join("\n"));
    expect(renderApp(input({ packages: ["channel-google-chat"] })).get("docker-compose.yml")).not.toContain("ports:");
  });
});

/**
 * Runs the config `renderApp` wrote for a selection with no packages,
 * returning what it hands to `defineMercuryConfig`: the persona is checked as
 * the core gets it, not as text.
 */
function evaluatedConfig(config: string): { persona: { name: string; identity: string; tone: string } } {
  const body = `const en = {};\nconst pkg = { version: "0.1.0" };\nconst envBoolean = (_, fallback) => fallback;\nconst envNumber = (_, fallback) => fallback;\nconst ollama = () => ({ model: (name) => ({ name }) });\n${config.replace(/^import .*$/gm, "").replace("export default defineMercuryConfig(", "return (")}`;
  return new Function(body)();
}

describe("renderApp: persona", () => {
  // #271: the whole persona is in the config.
  test("the whole persona is in the config: the name once, the role in identity, the core's tone with the name in it", () => {
    expect(evaluatedConfig(renderApp(input({ assistantName: "Hermes", role: "the platform team's release assistant" })).get("mercury.config.ts") ?? "").persona).toEqual({
      name: "Hermes",
      identity: "You are Hermes, the platform team's release assistant.",
      tone: DEFAULT_PERSONA_TONE.replaceAll("{{assistant}}", "Hermes"),
    });
  });

  test("the name is written once and referred to: no placeholder, no other copy of it", () => {
    const config = renderApp(input({ assistantName: "Hermes" })).get("mercury.config.ts") ?? "";
    expect(config).toContain('const name = "Hermes";\n');
    expect(config.match(/Hermes/g)).toHaveLength(1);
    expect(config).not.toContain("{{assistant}}");
  });

  test("the tone is written line by line, not as one long string", () => {
    const config = renderApp(input()).get("mercury.config.ts") ?? "";
    expect(config).toContain('    tone: [\n      "DO:",\n      "- Answer directly, in plain text only.",\n');
    expect(config).toContain('    ].join("\\n"),\n');
  });

  test("a name or a role with quotes, backslashes, backticks or $ patterns lands verbatim", () => {
    const name = `A$&B$' "C" \\D`;
    const role = "a `release` helper for ${team} \\ \\` co";
    expect(evaluatedConfig(renderApp(input({ assistantName: name, role })).get("mercury.config.ts") ?? "").persona).toMatchObject({ name, identity: `You are ${name}, ${role}.` });
  });

  // Regression: a role typed as a sentence ended up with a doubled period.
  test("a role that already ends with a period doesn't get a second one", () => {
    expect(evaluatedConfig(renderApp(input({ role: "a helper." })).get("mercury.config.ts") ?? "").persona.identity).toBe("You are Mercury, a helper.");
  });

  test("refuses a name the core would refuse", () => {
    expect(() => renderApp(input({ assistantName: "a".repeat(41) }))).toThrow("persona.name");
  });
});

describe("renderApp: README.md", () => {
  test("names the app, the template and what it's made of, by group", () => {
    const readme = renderApp(CUSTOM).get("README.md") ?? "";
    expect(readme.startsWith("# demo\n\nA Mercury app, scaffolded by `mfw create` from the `minimal` template.\n\n")).toBe(true);
    expect(readme).toContain("- Channels: channel-http\n- Auth: auth-static\n- Directory: directory-static\n- Tools: plugin-jira\n");
  });

  test("the layout: the config's version, the persona, the app's own plugins", () => {
    const readme = renderApp(MINIMAL).get("README.md") ?? "";
    expect(readme).toContain("Its `version` is the one in `package.json`, which the HTTP channel's `GET /version` shows to anyone, no token needed");
    expect(readme).toContain("- `mercury.config.ts`: what the app is made of");
    expect(readme).toContain("- `plugins/`: the app's own plugins, when it has any");
  });

  test("runs the app through mfw; says Qdrant starts with it only when it's there", () => {
    expect(renderApp(MINIMAL).get("README.md")).toContain("bun install\ncp .env.example .env\nmfw start\nmfw repl\n");
    expect(renderApp(MINIMAL).get("README.md")).toContain("starts the app in the background");
    expect(renderApp(COMPLETE).get("README.md")).toContain("starts the app with Qdrant in the background");
  });

  test("names the variables to fill in before the first start", () => {
    expect(renderApp(WEB).get("README.md")).toContain(
      "Before `mfw start`, fill in the variables the chosen pieces require: `OIDC_ISSUER`, `OIDC_AUDIENCE`, `SEARXNG_SECRET`.",
    );
    expect(renderApp(MINIMAL).get("README.md")).toContain("fill in the variables the chosen pieces require: `AUTH_STATIC_TOKENS`.");
  });

  test("HTTP channel: where the surface listens and which providers decide who calls", () => {
    expect(renderApp(MINIMAL).get("README.md")).toContain("and the auth provider, `auth-static`, decides who the token belongs to");
    expect(renderApp(input({ packages: ["channel-http", "auth-oidc", "auth-static"] })).get("README.md")).toContain(
      "and the auth providers, `auth-oidc` and `auth-static`, decide who the token belongs to",
    );
    expect(renderApp(input({ packages: ["channel-google-chat"] })).get("README.md")).not.toContain("## HTTP surface");
  });

  // #144: how a plugin's CLI gets its login, without naming plugins; only when a package keeps one.
  test("explains how a plugin's CLI gets its login only when a package keeps one", () => {
    expect(renderApp(MINIMAL).get("README.md")).not.toContain("## CLI credentials");
    const section = (renderApp(CUSTOM).get("README.md") ?? "").split("## CLI credentials")[1] ?? "";
    expect(section).toStartWith("\n\nSome tool plugins run a CLI.");
    expect(section).toContain("\nmfw credentials setup <plugin>\nmfw credentials check <plugin>\n");
    for (const name of ["jira", "bitbucket", "atlassian"]) expect(section).not.toContain(name);
  });
});

describe("renderApp: validation", () => {
  test.each(["Demo", "my app", "@scope/demo", "", ".demo", "_demo", "a".repeat(215)])("rejects the app name %p", (name) => {
    expect(() => renderApp(input({ name }))).toThrow("app name");
  });

  test.each(["demo", "my-app", "app2", "acme.mercury", "a_b"])("accepts the app name %p", (name) => {
    expect(() => renderApp(input({ name }))).not.toThrow();
  });

  test("rejects a line break in the assistant name or role, and an empty one", () => {
    expect(() => renderApp(input({ assistantName: "Her\nmes" }))).toThrow("one line");
    expect(() => renderApp(input({ role: "a\nhelper" }))).toThrow("one line");
    expect(() => renderApp(input({ assistantName: "  " }))).toThrow("assistant name");
    expect(() => renderApp(input({ role: "" }))).toThrow("role");
  });
});

describe("resolvePackages", () => {
  test("what the packages need with a single provider comes along, as in the list", () => {
    expect(resolvePackages(["corrections"], manifests)).toEqual({ packages: ["wiki", "corrections", "store-qdrant"], problems: [] });
  });

  test("a need with several providers stays a problem", () => {
    expect(resolvePackages(["channel-http"], manifests).problems).toEqual(["channel-http needs auth: add one of auth-oidc, auth-static"]);
  });
});

describe("packagesProblems", () => {
  test("none for packages that hold together", () => {
    expect(packagesProblems(COMPLETE.packages, manifests)).toEqual([]);
  });

  test("an unknown id, naming the valid ones", () => {
    expect(packagesProblems(["slack"], manifests)).toEqual([`Unknown package "slack" (valid: ${CATALOG.map((e) => e.id).join(", ")})`]);
  });

  // #37: the HTTP channel doesn't start without an auth provider.
  test("a need none of them provides, naming who could", () => {
    expect(packagesProblems(["channel-http"], manifests)).toEqual(["channel-http needs auth: add one of auth-oidc, auth-static"]);
  });

  test("a package they need with a single provider, which they leave out", () => {
    expect(packagesProblems(["memory"], manifests)).toEqual(["store-qdrant is needed by memory: add it"]);
  });

  test("two packages holding the same capability", () => {
    expect(packagesProblems(["directory-static", "zitadel-directory"], manifests)).toEqual([
      "zitadel-directory: directory-static already provides directory",
    ]);
  });

  test("a package whose manifest wasn't read", () => {
    expect(packagesProblems(["plugin-jira"], new Map())).toEqual(["No manifest known for @mercury-fw/plugin-jira"]);
  });
});

describe("renderApp: web search", () => {
  test("SearXNG's settings: JSON on, no limiter", () => {
    expect(renderApp(WEB).get("searxng/settings.yml")).toBe(golden("web-search.searxng-settings.yml"));
  });

  // Cold review of #194: an empty secret let SearXNG start with its default key and exit, restarting forever.
  test("the compose file refuses to start SearXNG without its secret, saying where to set it", () => {
    expect(renderApp(WEB).get("docker-compose.yml")).toContain("      SEARXNG_SECRET: ${SEARXNG_SECRET:?set SEARXNG_SECRET in .env (see .env.example)}\n");
  });

  test("an empty SEARXNG_URL falls back to the compose service", () => {
    expect(renderApp(WEB).get("mercury.config.ts")).toContain('searxngBackend({ url: process.env.SEARXNG_URL || "http://searxng:8080" })');
  });
});
