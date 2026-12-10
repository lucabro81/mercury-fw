/**
 * `bun run new-plugin`: a first-party plugin package written into this
 * repository from the same templates `mfw plugin create` uses, with what the
 * repository needs around it (its changeset, the framework's group when it
 * moves with the framework, its README shaped as its catalog page on the site,
 * the `mfw create` catalog when asked), and the steps only a person can take. Planned against the real
 * repository's files, so a moved anchor fails here.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cliFlags, planNewPlugin, type NewPluginArgs } from "./new-plugin.ts";
import { root, workspaces } from "./workspaces.ts";

/** The repository as it is. */
const repo = {
  read: (path: string) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf-8") : undefined),
  workspaceNames: workspaces().map((w) => w.pkg.name),
};

const FRAMEWORK = (JSON.parse(readFileSync(join(root, "packages/libs/kit/package.json"), "utf-8")) as { version: string }).version;
const [MAJOR, MINOR] = FRAMEWORK.split(".");

const plan = (args: NewPluginArgs) => planNewPlugin(args, repo);

describe("planNewPlugin", () => {
  test("a tool on its own: its package in packages/tools, its changeset, nothing in the framework's group", () => {
    const { writes, notes } = plan({ kind: "tool", name: "guest-wifi" });
    expect([...writes.keys()].filter((p) => p.startsWith("packages/")).sort()).toEqual([
      "packages/tools/plugin-guest-wifi/README.md",
      "packages/tools/plugin-guest-wifi/index.test.ts",
      "packages/tools/plugin-guest-wifi/index.ts",
      "packages/tools/plugin-guest-wifi/messages.ts",
      "packages/tools/plugin-guest-wifi/package.json",
      "packages/tools/plugin-guest-wifi/skills/guest-wifi/SKILL.md",
      "packages/tools/plugin-guest-wifi/tools.test.ts",
      "packages/tools/plugin-guest-wifi/tools.ts",
      "packages/tools/plugin-guest-wifi/tsconfig.json",
    ]);
    const manifest = JSON.parse(writes.get("packages/tools/plugin-guest-wifi/package.json")!);
    expect(manifest.peerDependencies).toEqual({ "@mercury-fw/kit": `>=${MAJOR}.${MINOR}.0 <1.0.0` });
    expect(writes.get(".changeset/new-plugin-guest-wifi.md")).toBe('---\n"@mercury-fw/plugin-guest-wifi": minor\n---\n\n- first version\n');
    expect(writes.has(".changeset/config.json")).toBe(false);
    expect(notes).toEqual([
      "Wrote packages/tools/plugin-guest-wifi (@mercury-fw/plugin-guest-wifi), a tool plugin, and its changeset.",
      "Next:",
      "  bun install",
      "  bun run typecheck && bun run test && bun scripts/check-pack.ts",
      "  AGENTS.md: a line for it in the repo tree, under packages/tools/",
      "  replace the example tools with the plugin's own, and write its README: it's the plugin's page on the site",
      "After its first release (npm takes no trusted publisher before the package exists), from outside the repo:",
      "  npm login",
      "  npm publish <its tarball from bun pm pack> --access public",
      "  npm trust github @mercury-fw/plugin-guest-wifi --file publish.yml --repo lucabro81/mercury-fw --allow-publish --yes",
    ]);
  });

  test("its README is its catalog page: a title, Contents, Adding it and In production, the facts left to the site", () => {
    const readme = plan({ kind: "tool", name: "guest-wifi" }).writes.get("packages/tools/plugin-guest-wifi/README.md")!;
    const sections = readme.split("\n").filter((l) => l.startsWith("## "));
    expect(readme).toStartWith("# Guest wifi\n");
    expect(sections).toEqual(["## Contents", "## Adding it", "## In production"]);
    expect(readme).toContain("- [Adding it](#adding-it)\n- [In production](#in-production)\n");
    expect(readme).toContain("[its page](https://lucabro81.github.io/mercury-fw/plugins/plugin-guest-wifi/)");
    expect(readme).toContain('```ts title="mercury.config.ts"\nimport { guestWifiPlugin } from "@mercury-fw/plugin-guest-wifi";\n');
  });

  test("its package.json has the description the page uses and the variables its template reads", () => {
    const manifest = (kind: string, name: string, cli?: NewPluginArgs["cli"]) => {
      const { writes } = plan({ kind, name, ...(cli ? { cli } : {}) });
      const path = [...writes.keys()].find((p) => p.startsWith("packages/") && p.endsWith("/package.json"))!;
      return JSON.parse(writes.get(path)!) as { description: string; mercury?: Record<string, unknown> };
    };
    const tool = manifest("tool", "guest-wifi");
    expect(tool.description).toBe("Typed tools the model calls, each with its input schema.");
    expect(tool.mercury?.["env"]).toEqual([{ name: "GUEST_WIFI_URL", description: "the service's address", required: true }]);
    expect(manifest("channel", "guest-wifi").mercury?.["env"]).toEqual([
      { name: "GUEST_WIFI_PORT", description: "The port the channel listens on (empty: 4200)" },
    ]);
    expect(manifest("memory", "topics").mercury?.["env"]).toBeUndefined();
    expect(manifest("cli", "acme", { binary: "acme", repo: "acme/acme-cli", version: "1.2.3" }).mercury?.["env"]).toBeUndefined();
  });

  test("a provider's package.json declares the capability it provides; the other kinds declare none", () => {
    const mercury = (kind: string, name: string) => {
      const { writes } = plan({ kind, name });
      const path = [...writes.keys()].find((p) => p.startsWith("packages/") && p.endsWith("/package.json"))!;
      return (JSON.parse(writes.get(path)!) as { mercury?: Record<string, unknown> }).mercury;
    };
    expect(mercury("auth", "acme")?.["provides"]).toEqual(["auth"]);
    expect(mercury("directory", "acme")?.["provides"]).toEqual(["directory"]);
    expect(mercury("trace-sink", "acme")).toEqual({ provides: ["traceSink"] });
    expect(mercury("vector-index", "acme")).toEqual({ provides: ["vectorIndex"] });
    expect(mercury("conversation-store", "acme")).toEqual({ provides: ["conversationStore"] });
    expect(mercury("context-strategy", "acme")?.["provides"]).toEqual(["conversation"]);
    for (const kind of ["tool", "channel", "memory"]) expect(mercury(kind, "acme")?.["provides"]).toBeUndefined();
  });

  test("a memory plugin moves with the framework: its version, the fixed group", () => {
    const { writes } = plan({ kind: "memory", name: "topics" });
    expect(JSON.parse(writes.get("packages/memory/topics/package.json")!)).toMatchObject({
      version: FRAMEWORK,
      dependencies: { "@mercury-fw/kit": "workspace:*" },
    });
    const config = JSON.parse(writes.get(".changeset/config.json")!) as { fixed: string[][] };
    expect(config.fixed[0]).toContain("@mercury-fw/topics");
    expect(config.fixed[0]!.at(-1)).toBe("create-mercury-agent");
  });

  test.each([
    ["tool", false],
    ["cli", false],
    ["channel", false],
    ["auth", false],
    ["directory", false],
    ["memory", true],
    ["context-strategy", true],
    ["trace-sink", true],
    ["vector-index", true],
    ["conversation-store", true],
  ] as const)("a %s is in the framework's group unless told otherwise: %p", (kind, framework) => {
    const args: NewPluginArgs = { kind, name: "demo", ...(kind === "cli" ? { cli: { binary: "demo", repo: "acme/demo", version: "1.0.0" } } : {}) };
    expect(plan(args).writes.has(".changeset/config.json")).toBe(framework);
    expect(plan({ ...args, framework: !framework }).writes.has(".changeset/config.json")).toBe(!framework);
  });

  test("--catalog: the mfw create entry, its catalog test, the CLI's dev dependency, no page of its own", () => {
    const { writes } = plan({ kind: "channel", name: "guest-wifi", catalog: true });
    const catalog = writes.get("apps/cli/src/catalog.ts")!;
    expect(catalog).toContain(
      [
        "  {",
        '    id: "channel-guest-wifi",',
        '    group: "channels",',
        '    package: "@mercury-fw/channel-guest-wifi",',
        '    config: () => ({ imports: [{ names: "guestWifiChannel", package: "@mercury-fw/channel-guest-wifi" }], channel: "guestWifiChannel()" }),',
        "  },",
        "];",
      ].join("\n"),
    );
    expect(writes.get("apps/cli/src/catalog.test.ts")).toContain('      "traces:trace-jsonl",\n      "channels:channel-guest-wifi",\n    ]);');
    expect(JSON.parse(writes.get("apps/cli/package.json")!).devDependencies["@mercury-fw/channel-guest-wifi"]).toBe("workspace:*");
    expect([...writes.keys()].filter((p) => p.startsWith("apps/docs/"))).toEqual([]);
  });

  test("--catalog for a CLI plugin: a tool, trusted by the app for the CLI it downloads", () => {
    const { writes } = plan({ kind: "cli", name: "acme", catalog: true, cli: { binary: "acme", repo: "acme/acme-cli", version: "1.2.3" } });
    expect(writes.get("apps/cli/src/catalog.ts")).toContain(
      [
        '    id: "plugin-acme",',
        '    group: "tools",',
        '    package: "@mercury-fw/plugin-acme",',
        '    config: () => ({ imports: [{ names: "acmePlugin", package: "@mercury-fw/plugin-acme" }], plugin: "acmePlugin()" }),',
        '    trusts: ["@mercury-fw/plugin-acme"],',
      ].join("\n"),
    );
  });

  test("refuses --catalog for a kind mfw create doesn't offer", () => {
    expect(() => plan({ kind: "memory", name: "topics", catalog: true })).toThrow(
      "mfw create's catalog lists tools, CLI plugins, channels, auth providers and directories, not a memory plugin",
    );
  });

  test("refuses a name a package already has, or a folder already there", () => {
    expect(() => plan({ kind: "tool", name: "jira" })).toThrow("@mercury-fw/plugin-jira is there already");
    expect(() => plan({ kind: "memory", name: "wiki" })).toThrow("@mercury-fw/wiki is there already");
  });

  test("refuses what renderPlugin refuses", () => {
    expect(() => plan({ kind: "tool", name: "Guest" })).toThrow("a plugin's name is lowercase words");
    expect(() => plan({ kind: "cli", name: "acme" })).toThrow("a cli plugin needs its binary's name");
  });
});

describe("cliFlags", () => {
  test("a cli plugin's pin, from the three flags", () => {
    expect(cliFlags("cli", { "cli-binary": "acme", "cli-repo": "acme/acme-cli", "cli-version": "1.2.3" })).toEqual({ binary: "acme", repo: "acme/acme-cli", version: "1.2.3" });
  });

  test("nothing for another kind without them", () => {
    expect(cliFlags("tool", {})).toBeUndefined();
  });

  // Regression: a partial pin, or one given to another kind, was silently dropped.
  test("refuses some of them, or any for another kind", () => {
    expect(() => cliFlags("cli", { "cli-binary": "acme" })).toThrow("a cli plugin needs --cli-binary, --cli-repo and --cli-version");
    expect(() => cliFlags("tool", { "cli-binary": "acme" })).toThrow("--cli-binary, --cli-repo and --cli-version are for a cli plugin");
  });
});

describe("planNewPlugin's notes for the framework's group", () => {
  test("a package in the group asks for its name in AGENTS.md's list of the group", () => {
    expect(plan({ kind: "memory", name: "topics" }).notes).toContain("  AGENTS.md: its name in the fixed group's list (Versioning & changelog)");
    expect(plan({ kind: "tool", name: "guest-wifi" }).notes.some((n) => n.includes("fixed group's list"))).toBe(false);
  });
});

describe("where each kind goes", () => {
  test.each([
    ["tool", "packages/tools/plugin-demo"],
    ["cli", "packages/tools/plugin-demo"],
    ["memory", "packages/memory/demo"],
    ["context-strategy", "packages/memory/demo"],
    ["channel", "packages/channels/channel-demo"],
    ["auth", "packages/auth/auth-demo"],
    ["directory", "packages/directories/directory-demo"],
    ["trace-sink", "packages/traces/trace-demo"],
    ["vector-index", "packages/stores/store-demo"],
    ["conversation-store", "packages/stores/store-demo"],
  ] as const)("a %s in %s, with its manifest and tsconfig", (kind, dir) => {
    const args: NewPluginArgs = { kind, name: "demo", ...(kind === "cli" ? { cli: { binary: "demo", repo: "acme/demo", version: "1.0.0" } } : {}) };
    const { writes } = plan(args);
    const packageFiles = [...writes.keys()].filter((p) => p.startsWith("packages/"));
    expect(packageFiles.every((p) => p.startsWith(`${dir}/`))).toBe(true);
    expect(packageFiles).toContain(`${dir}/package.json`);
    expect(packageFiles).toContain(`${dir}/tsconfig.json`);
    expect(JSON.parse(writes.get(`${dir}/package.json`)!).repository.directory).toBe(dir);
  });
});
