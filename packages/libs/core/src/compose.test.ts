import { describe, it, expect, beforeAll, afterAll, spyOn } from "bun:test";
import { keptHistory } from "./session/__fixtures__/kept-history.ts";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pkg from "../package.json";
import { composeMercury } from "./compose.ts";
import { fakeVectorIndex } from "./memory/__fixtures__/fake-vector-index.ts";
import { fakeConversationStore } from "./memory/__fixtures__/fake-conversation-store.ts";
import type { MercuryConfig } from "./config/define-config.ts";
import { fakeEmbedding, fakeModel, fakeServer } from "./model/__fixtures__/fake-models.ts";
import { generateText } from "ai";
import { PLUGIN_API_VERSION, type PluginRuntimeContext } from "@mercury-fw/plugin-types";
import { OPERATOR_PRINCIPAL } from "./identity/people.ts";

// Nothing listens on this: Qdrant fails soft.
const ENV = {
  QDRANT_URL: "http://127.0.0.1:9",
};
// The models every composition below runs on: a server that serves nothing, and composing never asks them anything.
const MODELS = { turn: fakeModel("none") };
const WITH_EMBEDDING = { ...MODELS, embedding: fakeEmbedding("nomic") };

describe("composeMercury", () => {
  const saved: Record<string, string | undefined> = {};
  let vault: string;
  let data: string;

  beforeAll(async () => {
    vault = await mkdtemp(join(tmpdir(), "mercury-compose-"));
    data = await mkdtemp(join(tmpdir(), "mercury-compose-data-"));
    for (const [key, value] of Object.entries({ ...ENV, WIKI_VAULT_PATH: vault, MERCURY_DATA_PATH: data })) {
      saved[key] = process.env[key];
      process.env[key] = value;
    }
  });

  afterAll(async () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(vault, { recursive: true, force: true });
    await rm(data, { recursive: true, force: true });
  });

  /** Runs `fn` with MERCURY_DATA_PATH and WIKI_VAULT_PATH set to fresh folders of its own, `.mercury/` in the vault holding `legacy`. */
  async function withFreshFolders(legacy: Record<string, string>, fn: (dirs: { vault: string; data: string }) => Promise<void>): Promise<void> {
    const dirs = {
      vault: await mkdtemp(join(tmpdir(), "mercury-compose-")),
      data: join(await mkdtemp(join(tmpdir(), "mercury-compose-data-")), "data"),
    };
    for (const [path, content] of Object.entries(legacy)) {
      await mkdir(join(dirs.vault, ".mercury"), { recursive: true });
      await writeFile(join(dirs.vault, ".mercury", path), content);
    }
    const before = { vault: process.env.WIKI_VAULT_PATH, data: process.env.MERCURY_DATA_PATH };
    process.env.WIKI_VAULT_PATH = dirs.vault;
    process.env.MERCURY_DATA_PATH = dirs.data;
    try {
      await fn(dirs);
    } finally {
      process.env.WIKI_VAULT_PATH = before.vault;
      process.env.MERCURY_DATA_PATH = before.data;
      await rm(dirs.vault, { recursive: true, force: true });
      await rm(join(dirs.data, ".."), { recursive: true, force: true });
    }
  }

  /** A trace sink keeping what it's given: its build context and the events. */
  function collectingSink() {
    const events: Array<Record<string, unknown>> = [];
    const dirs: string[] = [];
    const sink = {
      apiVersion: 1,
      name: "collect",
      build: (ctx: { dir: string }) => {
        dirs.push(ctx.dir);
        return { write: (e: Record<string, unknown>) => void events.push(e), flush: async () => {} };
      },
    };
    return { sink, events, dirs };
  }

  // #379: Mercury's state needs a volume of its own; without one it would be lost at the next restart.
  it("refuses to start without MERCURY_DATA_PATH", async () => {
    const before = process.env.MERCURY_DATA_PATH;
    delete process.env.MERCURY_DATA_PATH;
    try {
      await expect(composeMercury({ plugins: [], models: MODELS })).rejects.toThrow("MERCURY_DATA_PATH is not set");
    } finally {
      process.env.MERCURY_DATA_PATH = before;
    }
  });

  // #379: the traces and their secret live in the data folder, not in the vault.
  it("gives the trace sink traces/ in the data folder, and keeps the secret there", async () => {
    await withFreshFolders({}, async ({ vault, data }) => {
      const { sink, dirs } = collectingSink();
      await composeMercury({ plugins: [], models: MODELS, traces: { sink } });
      expect(dirs).toEqual([join(data, "traces")]);
      expect((await readFile(join(data, "trace-secret"), "utf8")).trim()).toMatch(/^[0-9a-f]{64}$/);
      expect(await Bun.file(join(vault, ".mercury", "trace-secret")).exists()).toBe(false);
    });
  });

  // #379: an instance from before the data folder keeps its state, copied from the vault's .mercury/ on the first start.
  it("copies the vault's .mercury/ into an empty data folder, and says so in the traces", async () => {
    await withFreshFolders({ "profiles.json": '{"x":{}}', "trace-secret": `${"ab".repeat(32)}\n` }, async ({ data }) => {
      const { sink, events } = collectingSink();
      const app = await composeMercury({ plugins: [], models: MODELS, traces: { sink } });
      await app.tracer.flush();
      expect(await readFile(join(data, "profiles.json"), "utf8")).toBe('{"x":{}}');
      expect(events.find((e) => e.kind === "system.migrated")).toMatchObject({
        kind: "system.migrated",
        area: "data-folder",
        entries: ["profiles.json", "trace-secret"],
      });
    });
  });

  it("emits no system.migrated when there was nothing to copy", async () => {
    await withFreshFolders({}, async () => {
      const { sink, events } = collectingSink();
      const app = await composeMercury({ plugins: [], models: MODELS, traces: { sink } });
      await app.tracer.flush();
      expect(events.some((e) => e.kind === "system.migrated")).toBe(false);
    });
  });

  // #310: the HTTP surface's /version answers what the core puts here.
  it("gives channels the framework's version on their runtime context", async () => {
    const config: MercuryConfig = { plugins: [], models: MODELS };
    const app = await composeMercury(config);
    expect(app.channelRuntime.frameworkVersion).toBe(pkg.version);
  });

  // #358: the app's own version, next to the framework's, as its config declares it.
  it("gives channels the app's version when the config declares one, trimmed, as is", async () => {
    for (const [declared, given] of [
      ["1.2.0", "1.2.0"],
      [" 1.2.0-beta.1 ", "1.2.0-beta.1"],
    ]) {
      const app = await composeMercury({ plugins: [], models: MODELS, version: declared });
      expect(app.channelRuntime.appVersion).toBe(given);
    }
  });

  /** The lines `composeMercury(config)` writes to stderr. */
  async function startupLines(config: MercuryConfig): Promise<string[]> {
    const lines: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      await composeMercury(config);
    } finally {
      console.error = original;
    }
    return lines;
  }

  // #383, #456: the models come from the config's `models`, each server and each role logged at startup.
  it("logs the server with its limits, and each role's model on it", async () => {
    const lines = await startupLines({ plugins: [], models: { turn: fakeModel("big", { think: false, temperature: 0.2, topK: 20, server: fakeServer({ capacity: 8, backgroundSlots: 2 }) }) } });
    expect(lines).toContain("[server] fake: fake at http://fake.example, capacity 8 (2 for background work)");
    expect(lines).toContain("[model] turn big on fake: think false, temperature 0.2, topK 20");
    expect(lines).toContain("[model] background: the turn's model");
  });

  it("logs a background model of its own and the embedding model", async () => {
    const lines = await startupLines({
      plugins: [],
      models: { turn: fakeModel("big"), background: fakeModel("small", { think: false }), embedding: fakeEmbedding("nomic") },
    });
    expect(lines).toContain("[model] turn big on fake: server defaults");
    expect(lines).toContain("[model] background small on fake: think false");
    expect(lines).toContain("[model] embedding nomic on fake");
  });

  // #456: the core knows no model server; where a server is, its provider package says.
  it("starts without OLLAMA_HOST: the core reads no model server's address of its own", async () => {
    const saved = process.env.OLLAMA_HOST;
    delete process.env.OLLAMA_HOST;
    try {
      const lines = await startupLines({ plugins: [], models: MODELS });
      expect(lines).toContain("[model] turn none on fake: server defaults");
    } finally {
      if (saved !== undefined) process.env.OLLAMA_HOST = saved;
    }
  });

  // #456: the terminal's context indicator asks the turn model's server.
  it("gives the context window of the turn model through its server, null when the server can't tell", async () => {
    const loaded = await composeMercury({ plugins: [], models: { turn: fakeModel("big", { server: fakeServer({ window: 65536 }) }) } });
    expect(await loaded.contextWindow()).toBe(65536);
    const silent = { ...fakeServer(), contextWindow: undefined };
    const unknown = await composeMercury({ plugins: [], models: { turn: fakeModel("big", { server: silent }) } });
    expect(await unknown.contextWindow()).toBeNull();
  });

  // #458: /health asks every declared server.
  it("health says the models answer only when every declared server does", async () => {
    const up = await composeMercury({ plugins: [], models: { turn: fakeModel("big"), embedding: fakeEmbedding("nomic") } });
    expect(await up.channelRuntime.reads?.health()).toMatchObject({ modelsReachable: true });
    const embeddingDown = fakeEmbedding("nomic", { server: fakeServer({ name: "cpu", ok: false }) });
    const down = await composeMercury({ plugins: [], models: { turn: fakeModel("big"), embedding: embeddingDown } });
    expect(await down.channelRuntime.reads?.health()).toMatchObject({ modelsReachable: false });
  });

  // #383: memory found by meaning needs an embedding model; an index declared without one can't work.
  it("refuses to start with a vector index and no embedding model, naming what's missing", async () => {
    await expect(
      composeMercury({ plugins: [], models: MODELS, vectorIndex: { apiVersion: 1, name: "fake", build: () => fakeVectorIndex() } }),
    ).rejects.toThrow("vectorIndex is declared but models.embedding isn't");
  });

  it("starts without an embedding model when there's no vector index", async () => {
    await expect(composeMercury({ plugins: [], models: MODELS })).resolves.toBeDefined();
  });

  // #23: the trace level is a config choice; a value it can't be stops startup instead of tracing something else.
  it("refuses to start on a trace level that isn't meta or args", async () => {
    const sink = { apiVersion: 1, name: "none", build: () => ({ write: () => {}, flush: async () => {} }) };
    await expect(composeMercury({ plugins: [], models: MODELS, traces: { sink, level: "full" as "meta" } })).rejects.toThrow(
      'traces.level must be "meta" or "args"',
    );
  });

  // #23: the startup report reaches the traces, structured: what runs, what was left out and why.
  it("reports how the instance started as a system.start event", async () => {
    const events: Array<Record<string, unknown>> = [];
    const sink = {
      apiVersion: 1,
      name: "collect",
      build: () => ({ write: (e: Record<string, unknown>) => void events.push(e), flush: async () => {} }),
    };
    const old = { apiVersion: 0, name: "old", description: "an old plugin" };
    const app = await composeMercury({
      plugins: [old],
      models: { turn: fakeModel("none", { temperature: 0.2 }), embedding: fakeEmbedding("nomic", { server: fakeServer({ name: "cpu", capacity: 2 }) }) },
      version: "1.2.0",
      traces: { sink },
    });
    await app.tracer.flush();
    const start = events.find((e) => e.kind === "system.start");
    expect(start).toMatchObject({
      kind: "system.start",
      framework: pkg.version,
      app: "1.2.0",
      models: {
        turn: { name: "none", server: "fake", capacity: 1 },
        background: { name: "none", server: "fake", capacity: 1 },
        embedding: { name: "nomic", server: "cpu", capacity: 2 },
      },
      plugins: { activated: [], left: [{ name: "old", reason: expect.stringContaining("apiVersion 0") }] },
      auth: { declared: [], active: false },
      directory: "none",
      credentials: expect.any(Array),
      traceLevel: "meta",
    });
  });

  // #379: the start says whether the instance has a vector index, the one its memory and recall need.
  it("reports the vector index in system.start: none declared, declared and active, declared and left out", async () => {
    const index = (apiVersion: number) => ({ apiVersion, name: "fake", build: () => fakeVectorIndex() });
    const cases: Array<[MercuryConfig["vectorIndex"], unknown]> = [
      [undefined, { declared: null, active: false }],
      [index(1), { declared: "fake", active: true }],
      [index(99), { declared: "fake", active: false }],
    ];
    for (const [vectorIndex, expected] of cases) {
      const { sink, events } = collectingSink();
      const app = await composeMercury({ plugins: [], models: WITH_EMBEDDING, traces: { sink }, ...(vectorIndex === undefined ? {} : { vectorIndex }) });
      await app.tracer.flush();
      expect(events.find((e) => e.kind === "system.start")?.vectorIndex).toEqual(expected);
    }
  });

  // #379: the conversations are read only from a declared store; without one a channel gets no conversation reads.
  it("reports the conversation store in system.start, and gives channels conversation reads only with one", async () => {
    const store = (apiVersion: number) => ({ apiVersion, name: "fake", build: () => fakeConversationStore() });
    const cases: Array<[MercuryConfig["conversationStore"], unknown, boolean]> = [
      [undefined, { declared: null, active: false }, false],
      [store(1), { declared: "fake", active: true }, true],
      [store(99), { declared: "fake", active: false }, false],
    ];
    for (const [conversationStore, expected, reads] of cases) {
      const { sink, events } = collectingSink();
      const app = await composeMercury({ plugins: [], models: MODELS, traces: { sink }, ...(conversationStore === undefined ? {} : { conversationStore }) });
      await app.tracer.flush();
      expect(events.find((e) => e.kind === "system.start")?.conversationStore).toEqual(expected);
      expect(app.channelRuntime.reads?.conversations !== undefined).toBe(reads);
      expect(app.channelRuntime.conversations !== undefined).toBe(reads);
    }
  });

  // #383: each role's model reaches the work it's for. A plugin gets the turn's
  // model as ctx.model and its own handle's through ctx.modelFor.
  it("hands a plugin the turn model and, through modelFor, the model of a handle it was given", async () => {
    const own = fakeModel("query-writer");
    let seen: { model: unknown; first: unknown; again: unknown } | undefined;
    const plugin = {
      apiVersion: PLUGIN_API_VERSION,
      name: "own-model",
      description: "Answers with a model of its own.",
      build: (ctx: PluginRuntimeContext) => {
        const first = ctx.modelFor?.(own);
        seen = { model: ctx.model, first, again: ctx.modelFor?.(own) };
        return {};
      },
    };
    await composeMercury({ plugins: [plugin], models: { turn: fakeModel("big"), background: fakeModel("small") } });
    expect((seen?.model as { modelId: string }).modelId).toBe("big");
    expect((seen?.first as { modelId: string }).modelId).toBe("query-writer");
    expect(seen?.again).toBe(seen?.first);
  });

  // #458: a plugin's own server is one the agent depends on, like the roles' own.
  it("says a plugin's own server at startup, once, and asks it in /health", async () => {
    const box = fakeServer({ name: "box", endpoint: "http://box.example", ok: false });
    const plugin = {
      apiVersion: PLUGIN_API_VERSION,
      name: "own-model",
      description: "Answers with models of its own.",
      build: (ctx: PluginRuntimeContext) => {
        ctx.modelFor?.(fakeModel("one", { server: box }));
        ctx.modelFor?.(fakeModel("two", { server: box }));
        return {};
      },
    };
    const lines: string[] = [];
    const log = spyOn(console, "error").mockImplementation((line: unknown) => void lines.push(String(line)));
    try {
      const app = await composeMercury({ plugins: [plugin], models: MODELS });
      expect(lines.filter((l) => l.startsWith("[server] box"))).toEqual(["[server] box: fake at http://box.example, capacity 1"]);
      expect((await app.channelRuntime.reads?.health())).toMatchObject({ modelsReachable: false });
    } finally {
      log.mockRestore();
    }
  });

  // #383: the turn runs on `turn`, a plugin's work on `background` (as the
  // titles do), as a background job the traces report; #393: the plugin
  // hears the turn's record.
  it("runs the turn on the turn model and a plugin's job on the background model, and hands the plugin the turn's record", async () => {
    // Waited on as promises the fakes resolve, never on the clock.
    const events: Array<Record<string, unknown>> = [];
    let titleJobReported!: () => void;
    const titleJob = new Promise<void>((resolve) => {
      titleJobReported = resolve;
    });
    const sink = {
      apiVersion: 1,
      name: "collect",
      build: () => ({
        write: (e: Record<string, unknown>) => {
          events.push(e);
          if (e.kind === "background.job") titleJobReported();
        },
        flush: async () => {},
      }),
    };
    const server = fakeServer({ reply: "A short title" });
    const records: Array<Record<string, unknown>> = [];
    const titles = {
      apiVersion: PLUGIN_API_VERSION,
      name: "titles",
      description: "Names conversations.",
      actsAs: "anyone" as const,
      build: (ctx: PluginRuntimeContext) => ({
        onTurnRecord: (record: Record<string, unknown>) => {
          records.push(record);
          void ctx.job?.("title", "soon", () => generateText({ model: ctx.backgroundModel!, prompt: "name it" }));
        },
      }),
    };
    const app = await composeMercury({
      plugins: [titles],
      models: { turn: fakeModel("big", { server }), background: fakeModel("small", { server }) },
      conversationStore: { apiVersion: 1, name: "fake", build: () => fakeConversationStore() },
      access: { unknown: "allow" },
      traces: { sink },
    });
    await app.handleTurn(
      { channel: "http", multiUser: false, text: "hello", sessionKey: "http:alice:c1", principal: { provider: "static", id: "alice" }, logPrefix: "" },
      { onToolStart: () => {}, finalize: async () => {}, dispose: () => {} } as never,
    );
    await titleJob;
    expect(server.calls.map((c) => c.model)).toEqual(["big", "small"]);
    await app.tracer.flush();
    expect(events.filter((e) => e.kind === "background.job")).toEqual([
      expect.objectContaining({ kind: "background.job", job: "titles:title", urgency: "soon", models: ["small"], steps: 1, outcome: "done" }),
    ]);
    expect(records).toEqual([
      expect.objectContaining({ kind: "turn", outcome: "done", origin: "person", input: "hello", sessionKey: "http:alice:c1", person: { key: "static:alice" }, operator: false, answer: { content: "A short title" } }),
    ]);
  });

  // #458: the turn's own model calls count in their server's per-minute limits, though the turn runner takes their slot.
  it("a turn's calls use up its server's requests per minute, and the background work waits", async () => {
    const server = fakeServer({ reply: "ok", capacity: 4, limits: { requestsPerMinute: 1 } });
    let title: Promise<unknown> | undefined;
    const titles = {
      apiVersion: PLUGIN_API_VERSION,
      name: "titles",
      description: "Names conversations.",
      actsAs: "anyone" as const,
      build: (ctx: PluginRuntimeContext) => ({
        onTurnRecord: () => {
          title = ctx.job?.("title", "soon", () => generateText({ model: ctx.backgroundModel!, prompt: "name it", maxRetries: 0 })).then(() => "ran", () => "dropped");
        },
      }),
    };
    const app = await composeMercury({ plugins: [titles], models: { turn: fakeModel("big", { server }) }, access: { unknown: "allow" } });
    await app.handleTurn(
      { channel: "http", multiUser: false, text: "hello", sessionKey: "http:alice:c1", principal: { provider: "static", id: "alice" }, logPrefix: "" },
      { onToolStart: () => {}, finalize: async () => {}, dispose: () => {} } as never,
    );
    // The slots are free: only the minute's one request, the turn's, keeps the job waiting until the stop drops it.
    app.startCrons().stop();
    expect(await title).toBe("dropped");
    expect(server.calls).toHaveLength(1);
  });

  // #387: a plugin hears about the turns it was offered in, and its job runs
  // on the queue under its own name, its model calls (on the model it was
  // given) as background steps.
  it("hands a finished turn to a plugin's afterTurn, whose job runs on the queue as <plugin>:<name>", async () => {
    const events: Array<Record<string, unknown>> = [];
    let jobReported!: () => void;
    const jobDone = new Promise<void>((resolve) => {
      jobReported = resolve;
    });
    const sink = {
      apiVersion: 1,
      name: "collect",
      build: () => ({
        write: (e: Record<string, unknown>) => {
          events.push(e);
          if (e.kind === "background.job") jobReported();
        },
        flush: async () => {},
      }),
    };
    const turns: unknown[] = [];
    const plugin = {
      apiVersion: PLUGIN_API_VERSION,
      name: "memo",
      description: "Keeps notes.",
      actsAs: "anyone" as const,
      build: (ctx: PluginRuntimeContext) => ({
        afterTurn: (turn: unknown) => {
          turns.push(turn);
          void ctx.job?.("note", "idle", () => generateText({ model: ctx.model, prompt: "note it" }));
        },
      }),
    };
    const app = await composeMercury({
      plugins: [plugin],
      models: { turn: fakeModel("big", { server: fakeServer({ reply: "ok" }) }) },
      access: { unknown: "allow" },
      traces: { sink },
    });
    await app.handleTurn(
      { channel: "http", multiUser: false, text: "hello", sessionKey: "http:alice:c1", principal: { provider: "static", id: "alice" }, logPrefix: "" },
      { onToolStart: () => {}, finalize: async () => {}, dispose: () => {} } as never,
    );
    await jobDone;
    expect(turns).toEqual([
      expect.objectContaining({ sessionKey: "http:alice:c1", input: "hello", answer: "ok", operator: false, as: "anyone", multiUser: false }),
    ]);
    await app.tracer.flush();
    expect(events.filter((e) => e.kind === "background.job")).toEqual([
      expect.objectContaining({ job: "memo:note", urgency: "idle", models: ["big"], steps: 1, outcome: "done" }),
    ]);
    expect(events.filter((e) => e.kind === "plugin.hook")).toEqual([
      expect.objectContaining({ plugin: "memo", hook: "afterTurn", outcome: "done" }),
    ]);
  });

  // #387: a hook never holds the session's next turn, and a plugin kept from
  // a person by `access` never hears their turns.
  it("runs the session's next turn while a plugin's afterTurn is still going, and keeps a restricted plugin out", async () => {
    const heard: string[] = [];
    const hook = (name: string, actsAs: "anyone") => ({
      apiVersion: PLUGIN_API_VERSION,
      name,
      description: `Hooks as ${name}.`,
      actsAs,
      build: () => ({
        afterTurn: () => {
          heard.push(name);
          return new Promise<void>(() => {}); // never done
        },
      }),
    });
    const app = await composeMercury({
      plugins: [hook("open", "anyone"), hook("admins-only", "anyone")],
      models: { turn: fakeModel("big", { server: fakeServer({ reply: "ok" }) }) },
      access: { unknown: "allow", plugins: { "admins-only": { roles: ["admin"] } } },
    });
    const finalized: string[] = [];
    const sink = { onToolStart: () => {}, finalize: async (text: string) => void finalized.push(text), dispose: () => {} } as never;
    const turn = (text: string) => ({ channel: "http", multiUser: false, text, sessionKey: "http:alice:c1", principal: { provider: "static", id: "alice" }, logPrefix: "" }) as never;
    await app.handleTurn(turn("first"), sink);
    await app.handleTurn(turn("second"), sink);
    expect(finalized).toEqual(["ok", "ok"]);
    expect(heard).toEqual(["open", "open"]);
  });

  // #387: the context's layers reach the model: a session layer in the
  // system prompt, a turn layer in front of its message, there on later calls too.
  it("puts a profile's layers in what the model is sent: session in the system prompt, turn in front of the message", async () => {
    const server = fakeServer({ reply: "ok" });
    /** A prompt message's text, whether the SDK sent it as a string or as parts. */
    const textOf = (m: { content: unknown }) =>
      typeof m.content === "string" ? m.content : (m.content as Array<{ text?: string }>).map((p) => p.text ?? "").join("");
    const layered = (name: string, scope: "session" | "turn", text: string) => ({
      apiVersion: PLUGIN_API_VERSION,
      name,
      description: `Adds ${name}.`,
      actsAs: "anyone" as const,
      build: () => ({ context: { scope, build: async () => [text] } }),
    });
    const wiki = layered("wiki", "session", "WIKI INDEX");
    const rag = layered("rag", "turn", "RAG HIT");
    // A conversation kept whole, so the second turn reads the first.
    const keeper = {
      apiVersion: PLUGIN_API_VERSION,
      name: "keeper",
      description: "Keeps the conversation.",
      actsAs: "anyone" as const,
      build: () => ({ conversation: { open: async () => keptHistory() } }),
    };
    const app = await composeMercury({
      plugins: [wiki, rag, keeper],
      models: { turn: fakeModel("big", { server }) },
      access: { unknown: "allow" },
      context: { profiles: { default: { layers: [wiki, rag], budget: { maxChars: 1000 }, conversation: keeper } } },
    });
    const sink = { onToolStart: () => {}, finalize: async () => {}, dispose: () => {} } as never;
    const turn = (text: string) => ({ channel: "http", multiUser: false, text, sessionKey: "http:alice:c1", principal: { provider: "static", id: "alice" }, logPrefix: "" }) as never;
    await app.handleTurn(turn("first"), sink);
    await app.handleTurn(turn("second"), sink);
    // No conversation store: no title, so the two calls are the two turns'.
    expect(server.calls).toHaveLength(2);
    const [one, two] = server.calls.map((c) => c.prompt);
    expect(one![0]!.role).toBe("system");
    expect(textOf(one![0]!)).toContain("WIKI INDEX");
    expect(textOf(one!.at(-1)!)).toMatch(/^<context>\nRAG HIT\n<\/context>\n\n.*first$/s);
    // The second call starts with the first, whole (its context included), so the model's cache of it holds.
    expect(two!.slice(0, one!.length)).toEqual(one!);
    expect(textOf(two!.at(-1)!)).toMatch(/^<context>\nRAG HIT\n<\/context>\n\n.*second$/s);
  });

  // #387: the context's admin API reaches the channels only with a context,
  // over the settings kept in the data folder, and a change reaches the next turn.
  it("hands the channels contextAdmin over the settings kept in the data folder, applied at the start; none without a context", async () => {
    const rag = {
      apiVersion: PLUGIN_API_VERSION,
      name: "rag",
      description: "Adds rag.",
      actsAs: "anyone" as const,
      build: () => ({ context: { scope: "turn" as const, build: async () => [], knobs: { topK: { type: "integer" as const, default: 5, description: "How many" } } } }),
    };
    await withFreshFolders({}, async ({ data }) => {
      await mkdir(data, { recursive: true });
      await writeFile(join(data, "context-settings.json"), JSON.stringify({ version: 1, profiles: { default: { maxChars: 300, knobs: { rag: { topK: 7 } } } } }));
      const app = await composeMercury({
        plugins: [rag],
        models: MODELS,
        context: { profiles: { default: { layers: [rag], budget: { maxChars: 1000 } } } },
      });
      const admin = app.channelRuntime.contextAdmin!;
      const read = await admin.read(OPERATOR_PRINCIPAL);
      expect(read.ok && read.value.profiles.map((p) => [p.maxChars, p.layers[0]!.knobs[0]!.value])).toEqual([[300, 7]]);
      expect((await admin.update(OPERATOR_PRINCIPAL, "default", { knobs: { rag: { topK: 2 } } })).ok).toBe(true);
      expect(JSON.parse(await readFile(join(data, "context-settings.json"), "utf8")).profiles.default).toEqual({ maxChars: 300, knobs: { rag: { topK: 2 } } });
      expect((await readFile(join(data, "context-changes.jsonl"), "utf8")).trim().split("\n")).toHaveLength(1);
    });
    const bare = await composeMercury({ plugins: [], models: MODELS });
    expect(bare.channelRuntime.contextAdmin).toBeUndefined();
  });

  it("refuses to start on a context layer pointing at a plugin that isn't declared", async () => {
    const stray = { apiVersion: PLUGIN_API_VERSION, name: "stray", description: "Strays.", build: () => ({ context: { scope: "turn" as const, build: async () => [] } }) };
    await expect(
      composeMercury({ plugins: [], models: MODELS, context: { profiles: { default: { layers: [stray], budget: { maxChars: 10 } } } } }),
    ).rejects.toThrow('lists the plugin "stray", which isn\'t in plugins');
  });

  // #383, #458: a provider may skip the checks; every declared server's queue
  // is made at the start, so a wrong one stops it there, not at the first turn.
  it("refuses to start on servers and caps that can't work, whatever role they're in", async () => {
    const small = fakeModel("small");
    await expect(composeMercury({ plugins: [], models: { turn: fakeModel("big", { server: fakeServer({ capacity: 0 }) }) } })).rejects.toThrow(
      'server "fake": capacity must be a whole number from 1 up, got 0',
    );
    await expect(composeMercury({ plugins: [], models: { turn: small, background: fakeModel("over", { capacity: 2 }) } })).rejects.toThrow(
      'model "over" on server "fake": capacity must be a whole number from 1 to the server\'s (1), got 2',
    );
    await expect(
      composeMercury({ plugins: [], models: { turn: small, embedding: fakeEmbedding("nomic", { server: fakeServer({ endpoint: "http://other" }) }) } }),
    ).rejects.toThrow('two servers are named "fake"');
  });

  // #458: a plugin's model is the config's too: a server that can't work isn't an outage that leaves the plugin out.
  it("refuses to start when a plugin's own model is on a server declared twice, naming the plugin", async () => {
    const twin = fakeModel("query-writer", { server: fakeServer({ name: "twin", endpoint: "http://fake.example" }) });
    const writer = {
      apiVersion: PLUGIN_API_VERSION,
      name: "writer",
      description: "Writes queries.",
      actsAs: "anyone" as const,
      build: (ctx: PluginRuntimeContext) => {
        ctx.modelFor?.(twin);
        return {};
      },
    };
    await expect(composeMercury({ plugins: [writer], models: MODELS })).rejects.toThrow(
      'plugin "writer": the fake server at http://fake.example is declared twice, as "fake" and "twin"',
    );
  });

  // A stale config (the old `model`, no `models`) is refused by tsc; without it, the start stops saying what's missing.
  it("refuses to start without models.turn, naming what to declare", async () => {
    await expect(composeMercury({ plugins: [] } as unknown as MercuryConfig)).rejects.toThrow(
      "models.turn is required: declare the model the turns run on, on a provider package's server, as ollama({ name, ... }).model(...) from @mercury-fw/provider-ollama",
    );
  });

  it("gives channels no app version when the config declares none, or an empty one", async () => {
    for (const config of [{ plugins: [], models: MODELS }, { plugins: [], models: MODELS, version: "" }, { plugins: [], models: MODELS, version: "  " }] satisfies MercuryConfig[]) {
      const app = await composeMercury(config);
      expect("appVersion" in app.channelRuntime).toBe(false);
    }
  });
});
