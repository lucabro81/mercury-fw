/**
 * The models an app declares on an Ollama server: `ollamaModel` and
 * `ollamaEmbedding` give the handles its config holds, refused at once when
 * they can't work, and every handle carries the provider of its server, the
 * object the core calls to build, describe and check it.
 *
 * The server's address is the handle's `host`, or `OLLAMA_HOST` when it
 * doesn't say, and never a default: which server answers is a deployment's
 * decision. One provider per address, so the handles of one server share it
 * and its `ai-sdk-ollama` client.
 */
import { createOllama, type OllamaProvider } from "ai-sdk-ollama";
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelProvider, ModelSettings } from "@mercury-fw/plugin-types";
import { loadedContextLength, reachable, showModel } from "./server-api.ts";
import { describeSettings, ollamaSettings } from "./settings.ts";

/** What `ollamaModel` takes besides the name: how the model generates, how many requests its server serves at once, and where the server is. */
export type OllamaModelOptions = ModelSettings & {
  /** How many requests the model's server serves at once; 1 when left out. */
  capacity?: number;
  /** How many of those the work nobody waits on may take at once; 1 when left out. */
  backgroundSlots?: number;
  /** The server's address; `OLLAMA_HOST` when left out. */
  host?: string;
};

/** What `ollamaEmbedding` takes besides the name. */
export type OllamaEmbeddingOptions = {
  /** How many requests the model's server serves at once; 1 when left out. */
  capacity?: number;
  /** The server's address; `OLLAMA_HOST` when left out. */
  host?: string;
};

/** Throws unless `name` has something in it. */
function requireName(factory: string, name: string | undefined): string {
  if (name === undefined || name.trim() === "") {
    throw new Error(`${factory} needs the model's name and got none: is the variable it's read from set?`);
  }
  return name;
}

/** The server's address, `host` or `OLLAMA_HOST`, without a trailing slash; throws, naming the model, when neither is set. */
function requireHost(label: string, host: string | undefined): string {
  const address = host ?? process.env.OLLAMA_HOST;
  if (address === undefined || address.trim() === "") {
    throw new Error(`${label} needs the Ollama server's address: pass host, or set OLLAMA_HOST`);
  }
  return address.trim().replace(/\/+$/, "");
}

/** `capacity` checked: 1 when left out, otherwise a whole number from 1 up. */
function checkCapacity(label: string, capacity: number | undefined): number {
  if (capacity === undefined) return 1;
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new Error(`${label}: capacity must be a whole number from 1 up, got ${capacity}`);
  }
  return capacity;
}

/** `backgroundSlots` checked against `capacity`: 1 when left out; a whole number from 1 up, below a capacity above 1, 1 with capacity 1. */
function checkBackgroundSlots(label: string, capacity: number, backgroundSlots: number | undefined): number {
  if (backgroundSlots === undefined) return 1;
  if (!Number.isInteger(backgroundSlots) || backgroundSlots < 1) {
    throw new Error(`${label}: backgroundSlots must be a whole number from 1 up, got ${backgroundSlots}`);
  }
  if (capacity === 1 && backgroundSlots !== 1) {
    throw new Error(`${label}: backgroundSlots must be 1 with capacity 1, got ${backgroundSlots}`);
  }
  if (capacity > 1 && backgroundSlots >= capacity) {
    throw new Error(`${label}: backgroundSlots must be below capacity (${capacity}), got ${backgroundSlots}`);
  }
  return backgroundSlots;
}

/** The providers made so far, one per server address. */
const providers = new Map<string, ModelProvider>();

/** The provider of the server at `host` (without a trailing slash), made on first ask. */
function providerFor(host: string): ModelProvider {
  const existing = providers.get(host);
  if (existing !== undefined) return existing;
  let client: OllamaProvider | undefined;
  const ollama = (): OllamaProvider => (client ??= createOllama({ baseURL: host }));
  const provider: ModelProvider = Object.freeze({
    name: "ollama",
    language: (handle: MercuryModelHandle) => ollama()(handle.name, ollamaSettings(handle.settings)),
    embedding: (handle: MercuryEmbeddingHandle) => ollama().embeddingModel(handle.name),
    describe: (handle: MercuryModelHandle) => `${handle.name} on ollama ${host}: ${describeSettings(ollamaSettings(handle.settings))}`,
    health: async () => ({ ok: await reachable(host) }),
    contextWindow: (handle: MercuryModelHandle) => loadedContextLength(host, handle.name),
    details: async (handle: MercuryModelHandle) => ({ endpoint: host, ...(await showModel(host, handle.name)) }),
    openAICompatible: (handle: MercuryModelHandle) => ({ baseURL: `${host}/v1`, apiKey: "ollama", model: handle.name }),
  });
  providers.set(host, provider);
  return provider;
}

/**
 * A language model on an Ollama server: its name there, how it generates
 * (each setting left out isn't sent), how many requests it serves at once
 * (`capacity`, 1 when left out), how many of them the work nobody waits on may
 * take (`backgroundSlots`, 1 when left out), and the server (`host`,
 * `OLLAMA_HOST` when left out). Throws on an empty name, a value out of its
 * range or no server, so a wrong config stops the start.
 */
export function ollamaModel(name: string | undefined, options: OllamaModelOptions = {}): MercuryModelHandle {
  const checked = requireName("ollamaModel", name);
  const label = `ollamaModel(${JSON.stringify(checked)})`;
  const { capacity, backgroundSlots, host, ...given } = options;
  try {
    ollamaSettings(given);
  } catch (err) {
    throw new Error(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const settings = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as ModelSettings;
  const checkedCapacity = checkCapacity(label, capacity);
  return Object.freeze({
    provider: providerFor(requireHost(label, host)),
    kind: "language",
    name: checked,
    settings: Object.freeze(settings),
    capacity: checkedCapacity,
    backgroundSlots: checkBackgroundSlots(label, checkedCapacity, backgroundSlots),
  });
}

/** An embedding model on an Ollama server, with how many requests it serves at once (1 when left out) and the server (`host`, `OLLAMA_HOST` when left out). */
export function ollamaEmbedding(name: string | undefined, options: OllamaEmbeddingOptions = {}): MercuryEmbeddingHandle {
  const checked = requireName("ollamaEmbedding", name);
  const label = `ollamaEmbedding(${JSON.stringify(checked)})`;
  return Object.freeze({
    provider: providerFor(requireHost(label, options.host)),
    kind: "embedding",
    name: checked,
    capacity: checkCapacity(label, options.capacity),
  });
}
