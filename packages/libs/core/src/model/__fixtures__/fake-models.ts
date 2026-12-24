/**
 * Model servers and handles for the core's tests, serving nothing: the core
 * only ever reaches a model through the server its handle carries, so these
 * stand for any provider package's (`ollama(...)`, …) without a real one.
 * Each server records what it was asked to build and answers health and
 * context window as the test says; given a `reply`, its models answer every
 * call with it and record what they were sent.
 */
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelServer, ModelSettings, ServerLimits } from "@mercury-fw/plugin-types";

/** What a fake server was asked to build, in order. */
export type Built = Array<{ kind: "language" | "embedding"; name: string; settings?: Readonly<ModelSettings> }>;

/** A call one of a fake server's models answered: the model's name and the prompt it was sent. */
export type Call = { model: string; prompt: Array<{ role: string; content: unknown }> };

/**
 * A server building mock models, recording each build in `built`; `ok` and
 * `window` are its health and context window. Called `fake`, one request at a
 * time, unless the test says otherwise; its endpoint follows its name. With
 * `reply`, its models answer every (non-streamed) call with it, each recorded
 * in `calls`; without, a call fails.
 */
export function fakeServer(
  opts: {
    name?: string;
    endpoint?: string;
    capacity?: number;
    backgroundSlots?: number;
    limits?: ServerLimits;
    ok?: boolean;
    window?: number | null;
    reply?: string;
  } = {},
): ModelServer & { built: Built; calls: Call[] } {
  const built: Built = [];
  const calls: Call[] = [];
  const { reply, name = "fake" } = opts;
  return {
    provider: "fake",
    name,
    endpoint: opts.endpoint ?? `http://${name}.example`,
    capacity: opts.capacity ?? 1,
    backgroundSlots: opts.backgroundSlots ?? 1,
    ...(opts.limits === undefined ? {} : { limits: opts.limits }),
    built,
    calls,
    languageModel: (handle) => {
      built.push({ kind: "language", name: handle.name, settings: handle.settings });
      if (reply === undefined) return new MockLanguageModelV4({ modelId: handle.name });
      return new MockLanguageModelV4({
        modelId: handle.name,
        doGenerate: async (options) => {
          calls.push({ model: handle.name, prompt: options.prompt as Call["prompt"] });
          return {
            content: [{ type: "text", text: reply }],
            finishReason: { unified: "stop", raw: "stop" },
            usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
            warnings: [],
          } as never;
        },
      });
    },
    embeddingModel: (handle) => {
      built.push({ kind: "embedding", name: handle.name });
      return new MockEmbeddingModelV4({ modelId: handle.name });
    },
    describe: (handle) => {
      const set = Object.entries(handle.settings).map(([key, value]) => `${key} ${value}`);
      return set.length === 0 ? "server defaults" : set.join(", ");
    },
    health: async () => ({ ok: opts.ok ?? true }),
    contextWindow: async () => opts.window ?? null,
  };
}

/** The server the handles below run on when a test doesn't give one. */
const shared = fakeServer();

/** A language handle on `server` (a shared fake when left out), its cap the server's capacity when left out; checked by nothing: the scheduler's checks are the core's. */
export function fakeModel(name: string, opts: ModelSettings & { capacity?: number; server?: ModelServer } = {}): MercuryModelHandle {
  const { server = shared, capacity = server.capacity, ...settings } = opts;
  const set = Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)) as ModelSettings;
  return Object.freeze({ server, kind: "language", name, settings: Object.freeze(set), capacity });
}

/** An embedding handle on `server` (a shared fake when left out), its cap the server's capacity when left out. */
export function fakeEmbedding(name: string, opts: { capacity?: number; server?: ModelServer } = {}): MercuryEmbeddingHandle {
  const server = opts.server ?? shared;
  return Object.freeze({ server, kind: "embedding", name, capacity: opts.capacity ?? server.capacity });
}
