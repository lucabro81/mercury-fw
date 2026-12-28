import { describe, it, expect } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_API_VERSION, type Plugin } from "@mercury-fw/plugin-types";
import { loadPlugins, type LoadedPlugins, type PluginLoadContext } from "./plugin-loader.ts";

/**
 * The generic, fail-soft plugin loader — the mechanism the composition root
 * uses to turn a hand-listed set of plugin modules into the per-plugin tool
 * bundles, prompt fragments, status describers, and post-turn guards. It knows
 * nothing about any specific plugin — or about CLIs — these tests drive it with
 * synthetic ones. A real plugin's own `build()` behaviour is tested in that
 * plugin's package.
 *
 * The invariants that matter: every declared plugin is loaded when it
 * declares a compatible `apiVersion`; a plugin that fails — a
 * throwing `build()` — degrades as a whole unit (never half-wired) without
 * taking down the other plugins or the process; and activation is reported in
 * `activated` (there is no central config map to infer it from anymore).
 */
/** A synthetic plugin, defaulting to the compatible apiVersion, a description
 * and acting as the person (offered to everyone, nothing logged about it). */
function plug(p: Partial<Plugin> & Pick<Plugin, "name">): Plugin {
  return { apiVersion: PLUGIN_API_VERSION, description: `what ${p.name} does`, actsAs: "person", ...p };
}

/** Every loaded plugin's prompt fragment, skills and tool bundle, in load order. */
const fragments = (l: LoadedPlugins) => l.plugins.flatMap((p) => (p.promptFragment === undefined ? [] : [p.promptFragment]));
const skills = (l: LoadedPlugins) => l.plugins.flatMap((p) => p.skills);
const bundles = (l: LoadedPlugins) => l.plugins.flatMap((p) => (p.bundle === undefined ? [] : [p.bundle]));

function baseCtx(overrides: Partial<PluginLoadContext> = {}): PluginLoadContext {
  return {
    model: {} as never,
    env: {},
    log: () => {},
    assistantName: "Mercury",
    ...overrides,
  };
}

describe("loadPlugins", () => {
  it("activates an enabled plugin and collects its fragment", async () => {
    const plugin = plug({ name: "jira", systemPromptFragment: "FRAG" });
    const loaded = await loadPlugins([plugin], baseCtx());
    expect(loaded.activated).toEqual(["jira"]);
    expect(fragments(loaded)).toEqual(["FRAG"]);
    expect(bundles(loaded)).toEqual([]);
    expect(loaded.postTurnGuards).toEqual([]);
  });

  it("bundles a plugin's sessionTools factory with its post-processor, and collects its guards", async () => {
    const pp = (() => {}) as never;
    const factory = () => ({ jiraCommand: {} as never });
    const guard = { statusLabel: () => "l", statusId: "g", shouldRun: () => true, run: async () => ({ text: "", outcome: "success" as const }) };
    const plugin = plug({ name: "jira", build: () => ({ postProcess: pp, sessionTools: factory, postTurnGuards: [guard] }) });
    const loaded = await loadPlugins([plugin], baseCtx());
    expect(bundles(loaded)).toEqual([{ name: "jira", build: factory, postProcess: pp }]);
    expect(loaded.postTurnGuards).toEqual([guard]);
  });

  it("merges toolStatusDescribers across plugins, keyed by tool name", async () => {
    const jiraDescribe = () => "esecuzione jira";
    const bbDescribe = () => "esecuzione bitbucket";
    const p1 = plug({ name: "jira", build: () => ({ toolStatusDescribers: { jiraCommand: jiraDescribe } }) });
    const p2 = plug({ name: "bitbucket", build: () => ({ toolStatusDescribers: { bitbucketCommand: bbDescribe } }) });
    const loaded = await loadPlugins([p1, p2], baseCtx());
    expect(loaded.toolStatusDescribers).toEqual({ jiraCommand: jiraDescribe, bitbucketCommand: bbDescribe });
  });

  it("passes the runtime context (model, env, log, assistant's name) through to build()", async () => {
    let seen: unknown;
    const model = { id: "m" } as never;
    const plugin = plug({ name: "jira", build: (ctx) => { seen = ctx; return {}; } });
    await loadPlugins([plugin], baseCtx({ model, env: { JIRA_SITE_URL: "u" }, assistantName: "Poc" }));
    expect((seen as { assistantName: unknown }).assistantName).toBe("Poc");
    expect((seen as { model: unknown }).model).toBe(model);
    expect((seen as { env: unknown }).env).toEqual({ JIRA_SITE_URL: "u" });
    expect(typeof (seen as { log: unknown }).log).toBe("function");
  });

  it("hands build() the core's modelFor, so a plugin given a model handle gets that model", async () => {
    let seen: unknown;
    const handle = { name: "own" } as never;
    const modelFor = ((asked: unknown) => ({ modelOf: asked })) as never;
    const plugin = plug({ name: "jira", build: (ctx) => { seen = ctx.modelFor?.(handle); return {}; } });
    await loadPlugins([plugin], baseCtx({ modelFor }));
    expect(seen).toEqual({ modelOf: handle });
  });

  // #142: a declared plugin also had to be listed in MERCURY_CLIS, or the
  // loader skipped it without a word.
  it("loads every declared plugin, with nothing else to enable it", async () => {
    let built = false;
    const plugin = plug({ name: "jira", systemPromptFragment: "FRAG", build: () => ((built = true), {}) });
    const loaded = await loadPlugins([plugin], baseCtx());
    expect(built).toBe(true);
    expect(loaded.activated).toEqual(["jira"]);
    expect(fragments(loaded)).toEqual(["FRAG"]);
  });

  // #280: every text a plugin shows a person is its own, under its name, so
  // two plugins can't take each other's keys or the core's.
  it("collects the English texts of every plugin that activated", async () => {
    const loaded = await loadPlugins(
      [
        plug({ name: "jira", messages: { "jira.status": "Reading Jira" } }),
        plug({ name: "web-search", messages: { "web-search.choice.once": "Only this time" } }),
        plug({ name: "broken", messages: { "broken.x": "x" }, build: () => { throw new Error("no"); } }),
      ],
      baseCtx(),
    );
    expect(loaded.messages).toEqual({ "jira.status": "Reading Jira", "web-search.choice.once": "Only this time" });
  });

  it("doesn't activate a plugin whose texts reach outside its name, and says which", async () => {
    const logs: string[] = [];
    let built = false;
    const loaded = await loadPlugins(
      [
        plug({ name: "jira", messages: { "jira.ok": "ok", "core.access.unknown": "hijacked" }, build: () => ((built = true), {}) }),
        plug({ name: "bitbucket", messages: { "bitbucket.ok": "ok" } }),
      ],
      baseCtx({ log: (m) => logs.push(m) }),
    );
    expect(loaded.activated).toEqual(["bitbucket"]);
    expect(built).toBe(false);
    expect(loaded.messages).toEqual({ "bitbucket.ok": "ok" });
    expect(logs).toEqual(['plugin "jira" not activated: key "core.access.unknown" is outside the "jira." namespace']);
  });

  // Review of #280: a plugin named after the core's or the app's namespace
  // passed the check and could overwrite their texts.
  it("doesn't activate a plugin named core or app, whose keys would be the core's or the app's", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins(
      [
        plug({ name: "core", messages: { "core.access.unknown": "x" } }),
        plug({ name: "app", messages: {} }),
        plug({ name: "constructor" }),
      ],
      baseCtx({ log: (m) => logs.push(m) }),
    );
    expect(loaded.activated).toEqual(["constructor"]);
    expect(logs).toEqual([
      'plugin "core" not activated: "core" is reserved for the core\'s own texts',
      'plugin "app" not activated: "app" is reserved for the app\'s own texts',
    ]);
  });

  it("doesn't activate a plugin with a key that is its bare name, or a text that isn't one", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins(
      [
        plug({ name: "jira", messages: { jira: "x" } }),
        plug({ name: "bitbucket", messages: { "bitbucket.n": 3 as unknown as string } }),
      ],
      baseCtx({ log: (m) => logs.push(m) }),
    );
    expect(loaded.activated).toEqual([]);
    expect(logs).toEqual([
      'plugin "jira" not activated: key "jira" is outside the "jira." namespace',
      'plugin "bitbucket" not activated: key "bitbucket.n" isn\'t a string',
    ]);
  });

  it("doesn't activate a plugin with no description, a blank one, or one that isn't text, and says why", async () => {
    const logs: string[] = [];
    let built = false;
    const loaded = await loadPlugins(
      [
        plug({ name: "jira", description: undefined as unknown as string, build: () => ((built = true), {}) }),
        plug({ name: "bitbucket", description: "  \n" }),
        plug({ name: "zitadel", description: 3 as unknown as string }),
        plug({ name: "web-search" }),
      ],
      baseCtx({ log: (m) => logs.push(m) }),
    );
    expect(loaded.activated).toEqual(["web-search"]);
    expect(built).toBe(false);
    expect(logs).toEqual([
      'plugin "jira" not activated: it has no description',
      'plugin "bitbucket" not activated: it has no description',
      'plugin "zitadel" not activated: it has no description',
    ]);
  });

  // Review of #291: the prompt lists one plugin per line, and a description
  // with a line break would split its entry.
  it("doesn't activate a plugin whose description spans more than one line, and says why; trims the rest", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins(
      [plug({ name: "jira", description: "Reads Jira issues.\n- admin: Does anything." }), plug({ name: "bitbucket", description: "Reads pull requests.\n" })],
      baseCtx({ log: (m) => logs.push(m) }),
    );
    // A line break at the end, as a text read from a file has, is trimmed.
    expect(loaded.activated).toEqual(["bitbucket"]);
    expect(loaded.plugins.map((p) => p.description)).toEqual(["Reads pull requests."]);
    expect(logs).toEqual(['plugin "jira" not activated: its description isn\'t one line']);
  });

  it("skips a plugin whose apiVersion is incompatible with this core — logs why, does not build it", async () => {
    const logs: string[] = [];
    let built = false;
    const plugin = plug({
      name: "jira",
      apiVersion: PLUGIN_API_VERSION + 1,
      systemPromptFragment: "FRAG",
      build: () => { built = true; return {}; },
    });
    const loaded = await loadPlugins([plugin], baseCtx({ log: (m) => logs.push(m) }));
    expect(built).toBe(false);
    expect(loaded.activated).toEqual([]);
    expect(fragments(loaded)).toEqual([]);
    expect(logs.some((l) => l.includes("jira") && l.includes("apiVersion") && l.includes("incompatible"))).toBe(true);
  });

  it("degrades a plugin as a unit: a throwing build() contributes nothing and doesn't stop the others", async () => {
    const logs: string[] = [];
    const bad = plug({ name: "bad", systemPromptFragment: "B", build: () => { throw new Error("kaboom"); } });
    const good = plug({ name: "good", systemPromptFragment: "G" });
    const loaded = await loadPlugins([bad, good], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual(["good"]);
    expect(fragments(loaded)).toEqual(["G"]);
    expect(logs.some((l) => l.includes("bad") && l.includes("failed to load") && l.includes("kaboom"))).toBe(true);
  });

  it("aggregates multiple plugins in listing order — bundles per plugin, concatenates fragments and guards", async () => {
    const fA = () => ({ a: {} as never });
    const fB = () => ({ b: {} as never });
    const gA = { statusLabel: () => "a", statusId: "a", shouldRun: () => true, run: async () => ({ text: "", outcome: "success" as const }) };
    const gB = { statusLabel: () => "b", statusId: "b", shouldRun: () => true, run: async () => ({ text: "", outcome: "success" as const }) };
    const p1 = plug({ name: "p1", systemPromptFragment: "F1", build: () => ({ sessionTools: fA, postTurnGuards: [gA] }) });
    const p2 = plug({ name: "p2", systemPromptFragment: "F2", build: () => ({ sessionTools: fB, postTurnGuards: [gB] }) });
    const loaded = await loadPlugins([p1, p2], baseCtx());
    expect(loaded.activated).toEqual(["p1", "p2"]);
    expect(fragments(loaded)).toEqual(["F1", "F2"]);
    expect(bundles(loaded)).toEqual([
      { name: "p1", build: fA },
      { name: "p2", build: fB },
    ]);
    expect(loaded.postTurnGuards).toEqual([gA, gB]);
  });

  it("concatenates the skills of every loaded plugin, in listing order", async () => {
    const s1 = { name: "a", description: "da", body: "ba" };
    const s2 = { name: "b", description: "db", body: "bb" };
    const p1 = plug({ name: "p1", skills: [s1] });
    const p2 = plug({ name: "p2", skills: [s2] });
    const plain = plug({ name: "plain" });
    const loaded = await loadPlugins([p1, plain, p2], baseCtx());
    expect(skills(loaded)).toEqual([s1, s2]);
  });
});

// #176, #150: whose identity a plugin acts with decides who it's offered to,
// which the core works out per person; the loader records it per plugin.
describe("loadPlugins: whose identity each plugin acts with", () => {
  const login = { start: async () => ({ ok: false as const, error: "x" }), complete: async () => ({ ok: true as const }) };
  const tools = () => ({ t: {} as never });

  it("records a plugin acting as the person with its fragment, skills and tools, login included", async () => {
    const plugin = plug({
      name: "jira",
      actsAs: "person",
      systemPromptFragment: "FRAG",
      skills: [{ name: "jira", description: "d", body: "b" }],
      build: () => ({ sessionTools: tools, login }),
    });
    const loaded = await loadPlugins([plugin], baseCtx());
    expect(loaded.plugins).toEqual([
      {
        name: "jira",
        description: "what jira does",
        actsAs: "person",
        promptFragment: "FRAG",
        skills: [{ name: "jira", description: "d", body: "b" }],
        bundle: { name: "jira", build: tools, login },
        source: plugin,
      },
    ]);
  });

  it("records a plugin acting as Mercury, or declaring nothing, as acting as Mercury, and says who gets it", async () => {
    const logs: string[] = [];
    const asMercury = plug({ name: "admin", actsAs: "mercury", systemPromptFragment: "ADMIN", build: () => ({ sessionTools: tools }) });
    const undeclared = plug({ name: "other", actsAs: undefined, skills: [{ name: "other", description: "d", body: "b" }] });
    const loaded = await loadPlugins([asMercury, undeclared], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual(["admin", "other"]);
    expect(loaded.plugins).toEqual([
      { name: "admin", description: "what admin does", actsAs: "mercury", promptFragment: "ADMIN", skills: [], bundle: { name: "admin", build: tools }, source: asMercury },
      { name: "other", description: "what other does", actsAs: "mercury", skills: [{ name: "other", description: "d", body: "b" }], source: undeclared },
    ]);
    expect(logs).toEqual([
      'plugin "admin" acts as Mercury itself: offered only to people holding mercury.act-as-self or mercury.act-as-self.admin, and on the terminal',
      'plugin "other" acts as Mercury itself: offered only to people holding mercury.act-as-self or mercury.act-as-self.other, and on the terminal',
    ]);
  });
});

describe("loadPlugins dependsOn", () => {
  function recordingPlugin(name: string, order: string[], dependsOn?: string[]): Plugin {
    return plug({
      name,
      dependsOn,
      systemPromptFragment: name.toUpperCase(),
      build: () => { order.push(name); return {}; },
    });
  }

  it("loads a dependency before its dependent, even when the dependent is listed first", async () => {
    const order: string[] = [];
    const dependent = recordingPlugin("dependent", order, ["dep"]);
    const dep = recordingPlugin("dep", order);
    const loaded = await loadPlugins([dependent, dep], baseCtx());
    expect(order).toEqual(["dep", "dependent"]);
    expect(loaded.activated).toEqual(["dep", "dependent"]);
  });

  it("keeps listing order among plugins with no dependency between them", async () => {
    const order: string[] = [];
    const a = recordingPlugin("a", order);
    const b = recordingPlugin("b", order);
    const loaded = await loadPlugins([a, b], baseCtx());
    expect(order).toEqual(["a", "b"]);
    expect(loaded.activated).toEqual(["a", "b"]);
  });

  it("skips a dependent whose dependency failed to build, propagating transitively", async () => {
    const logs: string[] = [];
    const order: string[] = [];
    const a = recordingPlugin("a", order); // ok
    const b = plug({ name: "b", dependsOn: ["a"], build: () => { throw new Error("kaboom"); } });
    const c = recordingPlugin("c", order, ["b"]); // depends on the one that throws
    const loaded = await loadPlugins([a, b, c], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual(["a"]); // only a survives
    expect(order).not.toContain("c");
    expect(logs.some((l) => l.includes("b") && l.includes("kaboom"))).toBe(true);
    expect(logs.some((l) => l.includes("c") && l.includes("b"))).toBe(true);
  });

  it("skips a dependent that names an unknown dependency", async () => {
    const logs: string[] = [];
    const order: string[] = [];
    const dependent = recordingPlugin("dependent", order, ["ghost"]);
    const loaded = await loadPlugins([dependent], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual([]);
    expect(order).not.toContain("dependent");
    expect(logs.some((l) => l.includes("dependent") && l.includes("ghost"))).toBe(true);
  });

  it("breaks a dependency cycle fail-soft, still loading unrelated plugins", async () => {
    const logs: string[] = [];
    const order: string[] = [];
    const a = recordingPlugin("a", order, ["b"]);
    const b = recordingPlugin("b", order, ["a"]); // a <-> b cycle
    const c = recordingPlugin("c", order);
    const loaded = await loadPlugins([a, b, c], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual(["c"]);
    expect(order).toEqual(["c"]);
    // Each plugin in the cycle reported by name, the unrelated one not at all.
    expect(logs).toEqual([
      'plugin "a" not activated: part of or depends on a dependency cycle',
      'plugin "b" not activated: part of or depends on a dependency cycle',
    ]);
  });

  it("loads a chain of dependencies in order (a <- b <- c)", async () => {
    const order: string[] = [];
    const a = recordingPlugin("a", order);
    const b = recordingPlugin("b", order, ["a"]);
    const c = recordingPlugin("c", order, ["b"]);
    // listed out of dependency order on purpose
    const loaded = await loadPlugins([c, b, a], baseCtx());
    expect(order).toEqual(["a", "b", "c"]);
    expect(loaded.activated).toEqual(["a", "b", "c"]);
  });

  it("loads a diamond (d depends on b and c, both on a) in a valid order", async () => {
    const order: string[] = [];
    const a = recordingPlugin("a", order);
    const b = recordingPlugin("b", order, ["a"]);
    const c = recordingPlugin("c", order, ["a"]);
    const d = recordingPlugin("d", order, ["b", "c"]);
    const loaded = await loadPlugins([d, b, c, a], baseCtx());
    // a before b and c; b and c before d. b and c keep listing order (b, c).
    expect(order).toEqual(["a", "b", "c", "d"]);
    expect(loaded.activated).toEqual(["a", "b", "c", "d"]);
  });

  it("treats a self-dependency as unsatisfiable and skips it fail-soft, loading the rest", async () => {
    const logs: string[] = [];
    const order: string[] = [];
    const selfish = recordingPlugin("selfish", order, ["selfish"]);
    const other = recordingPlugin("other", order);
    const loaded = await loadPlugins([selfish, other], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual(["other"]);
    expect(order).toEqual(["other"]);
    expect(logs.some((l) => l.includes("selfish"))).toBe(true);
  });

  // Regression: a duplicated name in `dependsOn` (["a","a"]) once inflated the
  // dependency count past what the emit loop could decrement, wedging a plugin
  // whose dependency had actually loaded into the "cycle" bucket and dropping it
  // with a misleading reason. A present, loaded dependency must satisfy the
  // dependent no matter how many times it's listed.
  it("does not miscount a dependency named more than once in dependsOn", async () => {
    const order: string[] = [];
    const a = recordingPlugin("a", order);
    const dependent = recordingPlugin("dependent", order, ["a", "a"]);
    const loaded = await loadPlugins([dependent, a], baseCtx());
    expect(order).toEqual(["a", "dependent"]);
    expect(loaded.activated).toEqual(["a", "dependent"]);
  });
});

describe("loadPlugins: a folder of its own for each plugin", () => {
  /** A plugin that records the dataDir its build() got. */
  function recording(name: string, seen: Array<string | undefined>): Plugin {
    return plug({
      name,
      build: (ctx) => {
        seen.push(ctx.dataDir);
        return {};
      },
    });
  }

  it("creates <root>/<name> before build() and hands it over", async () => {
    const root = join(mkdtempSync(join(tmpdir(), "plugin-data-")), ".mercury", "plugins");
    const seen: Array<string | undefined> = [];

    const loaded = await loadPlugins([recording("web-search", seen)], baseCtx({ pluginDataRoot: root }));

    expect(seen).toEqual([join(root, "web-search")]);
    expect(existsSync(join(root, "web-search"))).toBe(true);
    expect(loaded.activated).toEqual(["web-search"]);
  });

  it("keeps what is already in the folder", async () => {
    const root = mkdtempSync(join(tmpdir(), "plugin-data-"));
    const seen: Array<string | undefined> = [];
    await loadPlugins([recording("web-search", seen)], baseCtx({ pluginDataRoot: root }));
    writeFileSync(join(root, "web-search", "kept.json"), "{}");

    await loadPlugins([recording("web-search", seen)], baseCtx({ pluginDataRoot: root }));

    expect(readFileSync(join(root, "web-search", "kept.json"), "utf8")).toBe("{}");
  });

  it("hands over no folder when the core has no root for them", async () => {
    const seen: Array<string | undefined> = [];

    await loadPlugins([recording("web-search", seen)], baseCtx());

    expect(seen).toEqual([undefined]);
  });

  it("a name that isn't a safe folder name gets no folder and a log line, and the plugin still loads", async () => {
    const root = mkdtempSync(join(tmpdir(), "plugin-data-"));
    const seen: Array<string | undefined> = [];
    const logs: string[] = [];

    const loaded = await loadPlugins(
      [recording("../escape", seen), recording("Web Search", seen), recording(".hidden", seen)],
      baseCtx({ pluginDataRoot: root, log: (m) => logs.push(m) }),
    );

    expect(seen).toEqual([undefined, undefined, undefined]);
    expect(loaded.activated).toEqual(["../escape", "Web Search", ".hidden"]);
    expect(logs).toContain(`plugin "../escape" gets no data folder: its name isn't a safe folder name`);
    expect(existsSync(join(root, "..", "escape"))).toBe(false);
  });

  it("a folder that can't be created gets no folder and a log line, and the plugin still loads", async () => {
    const dir = mkdtempSync(join(tmpdir(), "plugin-data-"));
    const root = join(dir, "not-a-folder");
    writeFileSync(root, "a file where the root should be");
    const seen: Array<string | undefined> = [];
    const logs: string[] = [];

    const loaded = await loadPlugins([recording("web-search", seen)], baseCtx({ pluginDataRoot: root, log: (m) => logs.push(m) }));

    expect(seen).toEqual([undefined]);
    expect(loaded.activated).toEqual(["web-search"]);
    expect(logs.some((m) => m.startsWith(`plugin "web-search" gets no data folder: `))).toBe(true);
  });
});

describe("loadPlugins: a plugin that acts as no one", () => {
  it("keeps actsAs anyone, logging nothing about Mercury acting as itself", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins([plug({ name: "web-search", actsAs: "anyone" })], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.plugins.map((p) => p.actsAs)).toEqual(["anyone"]);
    expect(logs).toEqual([]);
  });
});

// #23: the startup report in the traces says which plugins were left out, and why.
describe("loadPlugins: what was left out, and why", () => {
  it("every plugin that didn't activate is listed with the reason the log gives", async () => {
    const loaded = await loadPlugins(
      [
        plug({ name: "ok" }),
        plug({ name: "old", apiVersion: PLUGIN_API_VERSION - 1 }),
        plug({ name: "mute", description: "" }),
        plug({ name: "needy", dependsOn: ["missing"] }),
        plug({
          name: "broken",
          build: () => {
            throw new Error("no CLI binary");
          },
        }),
      ],
      baseCtx(),
    );
    expect(loaded.activated).toEqual(["ok"]);
    expect(loaded.left).toEqual([
      { name: "old", reason: `apiVersion ${PLUGIN_API_VERSION - 1} incompatible with this core (supports ${PLUGIN_API_VERSION})` },
      { name: "mute", reason: "it has no description" },
      { name: "needy", reason: 'dependency "missing" absent or failed' },
      { name: "broken", reason: "failed to load: no CLI binary" },
    ]);
  });

  it("nothing left out, an empty list", async () => {
    expect((await loadPlugins([plug({ name: "ok" })], baseCtx())).left).toEqual([]);
  });
});

describe("loadPlugins: hooks and jobs (#387)", () => {
  it("keeps each loaded plugin's own object, so the config can point at it", async () => {
    const plugin = plug({ name: "wiki" });
    const loaded = await loadPlugins([plugin], baseCtx());
    expect(loaded.plugins[0]!.source).toBe(plugin);
  });

  it("keeps a plugin's afterTurn, onTurnRecord and onSessionClose with the plugin they came from", async () => {
    const afterTurn = () => {};
    const onTurnRecord = () => {};
    const onSessionClose = () => {};
    const loaded = await loadPlugins(
      [plug({ name: "memo", build: () => ({ afterTurn, onTurnRecord, onSessionClose }) }), plug({ name: "jira", build: () => ({}) })],
      baseCtx(),
    );
    expect(loaded.plugins.map((p) => [p.name, p.afterTurn, p.onTurnRecord, p.onSessionClose])).toEqual([
      ["memo", afterTurn, onTurnRecord, onSessionClose],
      ["jira", undefined, undefined, undefined],
    ]);
  });

  it("gives build() a job that runs on the core's queue under the plugin's name", async () => {
    const queued: Array<[string, string]> = [];
    let job: ((name: string, urgency: "soon" | "idle", fn: () => Promise<number>) => Promise<number>) | undefined;
    await loadPlugins(
      [
        plug({
          name: "memo",
          build: (ctx) => {
            job = ctx.job;
            return {};
          },
        }),
      ],
      baseCtx({
        job: (name, urgency, fn) => {
          queued.push([name, urgency]);
          return fn();
        },
      }),
    );
    expect(await job!("index", "idle", async () => 42)).toBe(42);
    expect(queued).toEqual([["memo:index", "idle"]]);
  });

  it("with no queue, build() gets no job", async () => {
    let seen: unknown = "unset";
    await loadPlugins([plug({ name: "memo", build: (ctx) => ((seen = ctx.job), {}) })], baseCtx());
    expect(seen).toBeUndefined();
  });
});

describe("loadPlugins: context layers (#387)", () => {
  it("keeps a plugin's context layer with the plugin", async () => {
    const context = { scope: "turn" as const, build: async () => ["block"] };
    const loaded = await loadPlugins([plug({ name: "rag", build: () => ({ context }) })], baseCtx());
    expect(loaded.plugins[0]!.context).toBe(context);
  });

  it("doesn't load a plugin whose layer declares a knob that contradicts itself, and says which and why", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins(
      [
        plug({
          name: "rag",
          build: () => ({
            context: {
              scope: "turn",
              build: async () => [],
              knobs: { topK: { type: "integer", default: 5, description: "How many", min: 1, max: 3 } },
            },
          }),
        }),
        plug({
          name: "wiki",
          build: () => ({
            context: { scope: "session", build: async () => [], knobs: { depth: { type: "integer", default: 2, description: "How deep" } } },
          }),
        }),
      ],
      baseCtx({ log: (m) => logs.push(m) }),
    );
    expect(loaded.activated).toEqual(["wiki"]);
    expect(logs).toEqual(['plugin "rag" failed to load, skipped: its context knob "topK" doesn\'t hold: its default 5 is above its max 3']);
  });
});

describe("loadPlugins: what a plugin can use (#393)", () => {
  const index = { kind: "index" } as never;
  const store = { kind: "store" } as never;
  const embed = async () => [1, 2];

  it("waits for a build() that returns a promise, and keeps what it resolves with", async () => {
    const afterTurn = () => {};
    const loaded = await loadPlugins([plug({ name: "memo", build: async () => ({ afterTurn }) })], baseCtx());
    expect(loaded.activated).toEqual(["memo"]);
    expect(loaded.plugins[0]!.afterTurn).toBe(afterTurn);
  });

  it("leaves out, as a failure, a plugin whose build() rejects", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins([plug({ name: "memo", build: async () => Promise.reject(new Error("index away")) })], baseCtx({ log: (m) => logs.push(m) }));
    expect(loaded.activated).toEqual([]);
    expect(logs).toEqual(['plugin "memo" failed to load, skipped: index away']);
  });

  it("hands each plugin what it needs, and nothing it didn't ask for", async () => {
    const seen: Record<string, unknown> = {};
    const record = (name: string) => (ctx: Parameters<NonNullable<Plugin["build"]>>[0]) => {
      seen[name] = { vectorIndex: ctx.vectorIndex, conversations: ctx.conversations, embed: ctx.embed };
      return {};
    };
    await loadPlugins(
      [
        plug({ name: "memory", needs: ["vectorIndex", "embedding"], build: record("memory") }),
        plug({ name: "archive", needs: ["conversationStore"], build: record("archive") }),
        plug({ name: "jira", build: record("jira") }),
      ],
      baseCtx({ declared: ["vectorIndex", "conversationStore", "embedding"], provided: { vectorIndex: index, conversations: store, embed } }),
    );
    expect(seen).toEqual({
      memory: { vectorIndex: index, conversations: undefined, embed },
      archive: { vectorIndex: undefined, conversations: store, embed: undefined },
      jira: { vectorIndex: undefined, conversations: undefined, embed: undefined },
    });
  });

  it("stops the start when a plugin needs something the instance doesn't declare, naming the plugin and what", async () => {
    const built: string[] = [];
    await expect(
      loadPlugins(
        [plug({ name: "jira", build: () => (built.push("jira"), {}) }), plug({ name: "memory", needs: ["vectorIndex", "embedding"], build: () => (built.push("memory"), {}) })],
        baseCtx({ declared: ["embedding"], provided: { embed } }),
      ),
    ).rejects.toThrow('plugin "memory" needs the instance\'s vectorIndex, which mercury.config.ts doesn\'t declare');
    expect(built).toEqual([]);
  });

  it("leaves out a plugin whose need is declared but didn't start, and loads the rest", async () => {
    const logs: string[] = [];
    const loaded = await loadPlugins(
      [plug({ name: "memory", needs: ["vectorIndex"], build: () => ({}) }), plug({ name: "jira" })],
      baseCtx({ declared: ["vectorIndex"], provided: {}, log: (m) => logs.push(m) }),
    );
    expect(loaded.activated).toEqual(["jira"]);
    expect(loaded.left).toEqual([{ name: "memory", reason: "the instance's vectorIndex didn't start" }]);
    expect(logs).toEqual(['plugin "memory" not activated: the instance\'s vectorIndex didn\'t start']);
  });

  it("gives every plugin the background model, the tool log and the profiles", async () => {
    const backgroundModel = { kind: "background" } as never;
    const toolLog = { read: () => [] };
    const profiles = { languages: ["en"] } as never;
    let seen: unknown;
    await loadPlugins(
      [plug({ name: "memo", build: (ctx) => ((seen = [ctx.backgroundModel, ctx.toolLog, ctx.profiles]), {}) })],
      baseCtx({ backgroundModel, toolLog, profiles }),
    );
    expect(seen).toEqual([backgroundModel, toolLog, profiles]);
  });

  it("gives build() a daily that registers the work under the plugin's name", async () => {
    const registered: Array<[string, { at: string; timeZone?: string }]> = [];
    const fn = () => {};
    await loadPlugins(
      [plug({ name: "wiki", build: (ctx) => (ctx.daily!("review", { at: "03:00" }, fn), {}) })],
      baseCtx({ daily: (name, when) => (registered.push([name, when]), () => {}) }),
    );
    expect(registered).toEqual([["wiki:review", { at: "03:00" }]]);
  });

  it("stops the start when a plugin asks daily for a time that can't be, even though its build() went on", async () => {
    await expect(
      loadPlugins(
        [
          plug({
            name: "wiki",
            build: (ctx) => {
              try {
                ctx.daily!("review", { at: "25:00" }, () => {});
              } catch {
                // a plugin swallowing the error doesn't make the config right
              }
              return {};
            },
          }),
        ],
        baseCtx({
          daily: () => {
            throw new Error('"25:00" isn\'t a time of day (HH:MM)');
          },
        }),
      ),
    ).rejects.toThrow('plugin "wiki": its daily "review" can\'t be set: "25:00" isn\'t a time of day (HH:MM)');
  });

  it("keeps a plugin's conversation owner with the plugin", async () => {
    const conversation = { open: async () => ({}) as never };
    const loaded = await loadPlugins([plug({ name: "window", build: () => ({ conversation }) })], baseCtx());
    expect(loaded.plugins[0]!.conversation).toBe(conversation);
  });
});

describe("loadPlugins: a plugin that fails leaves no daily work behind (#393, review)", () => {
  it("cancels the daily work a plugin registered before its build failed, and keeps a loaded plugin's", async () => {
    const live: string[] = [];
    const daily = (name: string) => {
      live.push(name);
      return () => void live.splice(live.indexOf(name), 1);
    };
    await loadPlugins(
      [
        plug({
          name: "wiki",
          build: async (ctx) => {
            ctx.daily!("review", { at: "03:00" }, () => {});
            throw new Error("vault away");
          },
        }),
        plug({ name: "notes", build: (ctx) => (ctx.daily!("tidy", { at: "04:00" }, () => {}), {}) }),
      ],
      baseCtx({ daily }),
    );
    expect(live).toEqual(["notes:tidy"]);
  });
});
