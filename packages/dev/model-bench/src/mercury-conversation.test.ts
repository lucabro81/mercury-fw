/**
 * The real conversation on a stand-in for Ollama, which records what the
 * model is sent: what a suite composes has to reach the model.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conversationWindow } from "@mercury-fw/conversation-window";
import type { ConversationStorePlugin, VectorIndexPlugin } from "@mercury-fw/channel-types";
import { PLUGIN_API_VERSION, type MercuryModelHandle, type Plugin, type PluginRuntimeContext } from "@mercury-fw/plugin-types";
import { ollama } from "@mercury-fw/provider-ollama";
import { wiki } from "@mercury-fw/wiki";
import type { ModelEntry } from "./models.ts";
import { openMercuryConversation } from "./mercury-conversation.ts";

type Request = { model: string; messages: Array<{ role: string; content: string }>; tools?: Array<{ function: { name: string } }> };

let dir: string;
let requests: Request[];
let server: ReturnType<typeof Bun.serve>;
let model: ModelEntry;
let env: Record<string, string | undefined>;

beforeEach(() => {
  env = { ...process.env };
  dir = mkdtempSync(join(tmpdir(), "model-bench-test-"));
  requests = [];
  server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      if (!req.url.endsWith("/api/chat")) return new Response("not here", { status: 404 });
      const request = (await req.json()) as Request;
      requests.push(request);
      const message = { role: "assistant", content: `answer ${requests.length}` };
      return new Response(`${JSON.stringify({ model: request.model, created_at: new Date().toISOString(), message, done: true, done_reason: "stop", prompt_eval_count: 1, eval_count: 1 })}\n`);
    },
  });
  model = { key: "m", handle: ollama({ name: "model", host: `http://localhost:${server.port}` }).model("m", { think: false }), model: "m", settings: { think: false } };
});
afterEach(async () => {
  await server.stop(true);
  rmSync(dir, { recursive: true, force: true });
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
});

const bare = { apiVersion: PLUGIN_API_VERSION, name: "orders", description: "The shop's orders.", actsAs: "anyone", build: () => ({}) } as unknown as Plugin;
/** The person's and the model's messages of a request, without the stamp on each turn. */
const said = (r: Request) => r.messages.filter((m) => m.role !== "system").map((m) => `${m.role}: ${m.content.split("\n").at(-1)}`);

describe("openMercuryConversation", () => {
  // The bench composed no conversation plugin, so every turn of a task read
  // only itself: "which of those" asked about nothing (#304).
  test("with the suite's conversation, a turn reads the ones before it", async () => {
    const conversation = await openMercuryConversation({ plugins: [bare], conversation: conversationWindow({ reopen: false }) }, dir, model);
    await conversation.send("Show me the open issues.");
    await conversation.send("Which of those are Marco's?");
    expect(said(requests[1]!)).toEqual(["user: Show me the open issues.", "assistant: answer 1", "user: Which of those are Marco's?"]);
    expect(requests[1]!.tools!.map((t) => t.function.name)).toContain("recall_tool_calls");
  });

  test("without one, each turn reads only itself", async () => {
    const conversation = await openMercuryConversation({ plugins: [bare] }, dir, model);
    await conversation.send("one");
    await conversation.send("two");
    expect(said(requests[1]!)).toEqual(["user: two"]);
  });

  // A task's wiki notes were written for a wiki nobody composed, and its
  // check asked for a tool the model never had (#304).
  test("with the suite's wiki, the model has its tools", async () => {
    const conversation = await openMercuryConversation({ plugins: [bare, wiki({ vaultPath: join(dir, "wiki") })] }, dir, model);
    await conversation.send("How many open issues does the shop have?");
    expect(requests[0]!.tools!.map((t) => t.function.name)).toContain("grep");
  });

  test("the suite's stores and embedding model reach the plugins that need them, as the suite gave them", async () => {
    const index = { ready: async () => {} };
    const store = { ready: async () => {} };
    const got: Record<string, unknown> = {};
    const documents = {
      ...bare,
      name: "documents",
      needs: ["vectorIndex", "conversationStore", "embedding"],
      build: (ctx: Record<string, unknown>) => {
        Object.assign(got, { vectorIndex: ctx.vectorIndex, conversations: ctx.conversations, embed: typeof ctx.embed });
        return {};
      },
    } as unknown as Plugin;
    const stores = {
      vectorIndex: { apiVersion: 1, name: "index", build: () => index } as unknown as VectorIndexPlugin,
      conversationStore: { apiVersion: 1, name: "store", build: () => store } as unknown as ConversationStorePlugin,
      embedding: ollama({ name: "suite", host: "http://elsewhere.example" }).embedding("e"),
    };
    await openMercuryConversation({ plugins: [documents], ...stores }, dir, model);
    expect(got.vectorIndex).toBe(index);
    expect(got.conversations).toBe(store);
    expect(got.embed).toBe("function");
  });

  // #458: the suite and the models file each declare their own server; on one machine they're two declarations
  // of it, which the core refuses in an app and nobody could avoid here.
  test("a suite's embedding model on the server the model runs on shares it, its cap within that server's capacity", async () => {
    const embedding = ollama({ name: "suite", host: `http://localhost:${server.port}`, capacity: 4 }).embedding("e", { capacity: 2 });
    const conversation = await openMercuryConversation({ plugins: [bare], embedding }, dir, model);
    expect((await conversation.send("one")).text).toBe("answer 1");
  });

  /** A plugin asking the core for a model of its own, and what it got. */
  const withOwnModel = (own: MercuryModelHandle) => {
    const got: unknown[] = [];
    const plugin = {
      ...bare,
      name: "writer",
      build: (ctx: PluginRuntimeContext) => {
        got.push(ctx.modelFor?.(own), ctx.modelFor?.(own));
        return {};
      },
    } as Plugin;
    return { plugin, got };
  };

  test("so does a plugin's own model", async () => {
    const { plugin, got } = withOwnModel(ollama({ name: "suite", host: `http://localhost:${server.port}`, capacity: 4 }).model("w", { capacity: 2 }));
    const conversation = await openMercuryConversation({ plugins: [plugin] }, dir, model);
    expect((await conversation.send("one")).text).toBe("answer 1");
    expect((got[0] as { modelId: string }).modelId).toBe("w");
    expect(got[1]).toBe(got[0]);
  });

  // The models file is each person's own: a suite's author can't know the names in it.
  test("a suite's server elsewhere may have the name of the model's", async () => {
    const elsewhere = ollama({ name: "model", host: "http://elsewhere.example" });
    const { plugin, got } = withOwnModel(elsewhere.model("w"));
    const conversation = await openMercuryConversation({ plugins: [plugin], embedding: elsewhere.embedding("e") }, dir, model);
    expect((await conversation.send("one")).text).toBe("answer 1");
    expect((got[0] as { modelId: string }).modelId).toBe("w");
  });

  test("a plugin whose store the suite doesn't give fails the opening with the core's own error", async () => {
    const documents = { ...bare, name: "documents", needs: ["vectorIndex"] } as Plugin;
    await expect(openMercuryConversation({ plugins: [documents] }, dir, model)).rejects.toThrow('plugin "documents" needs the instance\'s vectorIndex');
  });

  test("a conversation plugin that doesn't load fails the opening", async () => {
    const broken = {
      ...conversationWindow({ reopen: false }),
      build: () => {
        throw new Error("no window");
      },
    } as Plugin;
    await expect(openMercuryConversation({ plugins: [bare], conversation: broken }, dir, model)).rejects.toThrow(`the ${broken.name} plugin didn't load: no window`);
  });
});
