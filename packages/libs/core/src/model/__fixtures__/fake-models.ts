/**
 * Model handles for the core's tests, on a provider that serves nothing: the
 * core only ever reaches a model through the provider its handle carries, so
 * these stand for any provider package's (`ollamaModel`, …) without a server.
 * Each provider records what it was asked to build and answers health and
 * context window as the test says; given a `reply`, its models answer every
 * call with it and record what they were sent.
 */
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelProvider, ModelSettings } from "@mercury-fw/plugin-types";

/** What a fake provider was asked to build, in order. */
export type Built = Array<{ kind: "language" | "embedding"; name: string; settings?: Readonly<ModelSettings> }>;

/** A call one of a fake provider's models answered: the model's name and the prompt it was sent. */
export type Call = { model: string; prompt: Array<{ role: string; content: unknown }> };

/**
 * A provider building mock models, recording each build in `built`; `ok` and
 * `window` are its health and context window. With `reply`, its models answer
 * every (non-streamed) call with it, each recorded in `calls`; without, a call
 * fails.
 */
export function fakeProvider(
  opts: { name?: string; ok?: boolean; window?: number | null; reply?: string } = {},
): ModelProvider & { built: Built; calls: Call[] } {
  const built: Built = [];
  const calls: Call[] = [];
  const { reply } = opts;
  return {
    name: opts.name ?? "fake",
    built,
    calls,
    language: (handle) => {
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
    embedding: (handle) => {
      built.push({ kind: "embedding", name: handle.name });
      return new MockEmbeddingModelV4({ modelId: handle.name });
    },
    describe: (handle) => {
      const set = Object.entries(handle.settings).map(([key, value]) => `${key} ${value}`);
      return `${handle.name} on ${opts.name ?? "fake"}: ${set.length === 0 ? "server defaults" : set.join(", ")}`;
    },
    health: async () => ({ ok: opts.ok ?? true }),
    contextWindow: async () => opts.window ?? null,
  };
}

/** The provider the handles below use when a test doesn't give one. */
const shared = fakeProvider();

/** A language handle on `provider` (a shared fake when left out), checked by nothing: the scheduler's checks are the core's. */
export function fakeModel(
  name: string,
  opts: ModelSettings & { capacity?: number; backgroundSlots?: number; provider?: ModelProvider } = {},
): MercuryModelHandle {
  const { capacity = 1, backgroundSlots = 1, provider = shared, ...settings } = opts;
  const set = Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)) as ModelSettings;
  return Object.freeze({ provider, kind: "language", name, settings: Object.freeze(set), capacity, backgroundSlots });
}

/** An embedding handle on `provider` (a shared fake when left out). */
export function fakeEmbedding(name: string, opts: { capacity?: number; provider?: ModelProvider } = {}): MercuryEmbeddingHandle {
  return Object.freeze({ provider: opts.provider ?? shared, kind: "embedding", name, capacity: opts.capacity ?? 1 });
}
