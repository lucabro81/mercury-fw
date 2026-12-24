/**
 * An Ollama server as an app declares it: `ollama({ name, ... })` gives the
 * server, with its address and how many requests it serves at once, and the
 * models are declared on it, with its `model` and `embedding`. The server is
 * also what the core builds, describes and checks its models through
 * (`ModelServer`), and what they all share the slots of.
 *
 * Its address is `host`, or `OLLAMA_HOST` when it doesn't say, and never a
 * default: which server answers is a deployment's decision. A wrong value
 * stops the start here, naming the server.
 */
import { createOllama, type OllamaProvider } from "ai-sdk-ollama";
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelServer, ModelSettings } from "@mercury-fw/plugin-types";
import { loadedContextLength, reachable, showModel } from "./server-api.ts";
import { describeSettings, ollamaSettings } from "./settings.ts";

/** What `ollama` takes: the server's name in the app, where it is and what it serves at once. */
export type OllamaOptions = {
  /** What the app calls the server (`gb10`), in the startup lines, the traces and the errors; unique in the app. */
  name: string;
  /** The server's address; `OLLAMA_HOST` when left out. */
  host?: string;
  /** How many requests the server serves at once, every model on it counted; 1 when left out. */
  capacity?: number;
  /** How many of those the work nobody waits on may take at once; 1 when left out. */
  backgroundSlots?: number;
};

/** What a server's `model` takes besides the name: how the model generates, and its own cap. */
export type OllamaModelOptions = ModelSettings & {
  /** How many of the server's requests at once the model may take; the server's capacity when left out. */
  capacity?: number;
};

/** What a server's `embedding` takes besides the name. */
export type OllamaEmbeddingOptions = Pick<OllamaModelOptions, "capacity">;

/** An Ollama server, and the models declared on it. */
export type OllamaServer = ModelServer & {
  /**
   * A language model on the server: its name there, how it generates (each
   * setting left out isn't sent) and its own cap. Throws on an empty name or a
   * value out of its range, so a wrong config stops the start.
   */
  model(name: string | undefined, options?: OllamaModelOptions): MercuryModelHandle;
  /** An embedding model on the server, with its own cap. Throws on an empty name or a cap out of its range. */
  embedding(name: string | undefined, options?: OllamaEmbeddingOptions): MercuryEmbeddingHandle;
};

const isBlank = (value: string | undefined): value is undefined => value === undefined || value.trim() === "";

const wholeFromOne = (value: number) => Number.isInteger(value) && value >= 1;

/** Throws unless `name`, given to `factory`, has something in it. */
function requireName(factory: string, name: string | undefined): string {
  if (isBlank(name)) throw new Error(`${factory} needs the model's name and got none: is the variable it's read from set?`);
  return name;
}

/** The server's address, `host` or `OLLAMA_HOST`, without a trailing slash; throws when neither is set. */
function requireHost(label: string, host: string | undefined): string {
  const address = host ?? process.env.OLLAMA_HOST;
  if (isBlank(address)) throw new Error(`${label} needs the Ollama server's address: pass host, or set OLLAMA_HOST`);
  return address.trim().replace(/\/+$/, "");
}

/** Throws unless `capacity` and `backgroundSlots` work together: whole numbers from 1 up, the slots below a capacity above 1 and 1 with capacity 1. */
function checkSlots(label: string, capacity: number, backgroundSlots: number): void {
  for (const [field, value] of Object.entries({ capacity, backgroundSlots })) {
    if (!wholeFromOne(value)) throw new Error(`${label}: ${field} must be a whole number from 1 up, got ${value}`);
  }
  if (capacity === 1 && backgroundSlots !== 1) throw new Error(`${label}: backgroundSlots must be 1 with capacity 1, got ${backgroundSlots}`);
  if (capacity > 1 && backgroundSlots >= capacity) {
    throw new Error(`${label}: backgroundSlots must be below capacity (${capacity}), got ${backgroundSlots}`);
  }
}

/** A model's own cap checked against its server's capacity, which it is when left out. */
function checkCap(label: string, cap: number | undefined, capacity: number): number {
  if (cap === undefined) return capacity;
  if (!wholeFromOne(cap) || cap > capacity) {
    throw new Error(`${label}: capacity must be a whole number from 1 to the server's (${capacity}), got ${cap}`);
  }
  return cap;
}

/** Declares an Ollama server. Throws on no name, no address, or a capacity and background slots that can't work. */
export function ollama({ name, host, capacity = 1, backgroundSlots = 1 }: OllamaOptions): OllamaServer {
  if (isBlank(name)) {
    throw new Error("ollama needs a name for the server: ollama({ name: ... }), how the startup lines and the errors call it");
  }
  const label = `ollama(${JSON.stringify(name)})`;
  const endpoint = requireHost(label, host);
  checkSlots(label, capacity, backgroundSlots);
  let client: OllamaProvider | undefined;
  const sdk = (): OllamaProvider => (client ??= createOllama({ baseURL: endpoint }));

  const server: OllamaServer = Object.freeze({
    provider: "ollama",
    name,
    endpoint,
    capacity,
    backgroundSlots,
    languageModel: (handle: MercuryModelHandle) => sdk()(handle.name, ollamaSettings(handle.settings)),
    embeddingModel: (handle: MercuryEmbeddingHandle) => sdk().embeddingModel(handle.name),
    describe: (handle: MercuryModelHandle) => describeSettings(ollamaSettings(handle.settings)),
    health: async () => ({ ok: await reachable(endpoint) }),
    contextWindow: (handle: MercuryModelHandle) => loadedContextLength(endpoint, handle.name),
    details: (handle: MercuryModelHandle) => showModel(endpoint, handle.name),
    openAICompatible: (handle: MercuryModelHandle) => ({ baseURL: `${endpoint}/v1`, apiKey: "ollama", model: handle.name }),
    model(modelName: string | undefined, { capacity: cap, ...given }: OllamaModelOptions = {}): MercuryModelHandle {
      const checked = requireName(`${label}.model`, modelName);
      const modelLabel = `${label}.model(${JSON.stringify(checked)})`;
      try {
        ollamaSettings(given);
      } catch (err) {
        throw new Error(`${modelLabel}: ${err instanceof Error ? err.message : String(err)}`);
      }
      const settings = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as ModelSettings;
      return Object.freeze({ server, kind: "language", name: checked, settings: Object.freeze(settings), capacity: checkCap(modelLabel, cap, capacity) });
    },
    embedding(modelName: string | undefined, { capacity: cap }: OllamaEmbeddingOptions = {}): MercuryEmbeddingHandle {
      const checked = requireName(`${label}.embedding`, modelName);
      return Object.freeze({ server, kind: "embedding", name: checked, capacity: checkCap(`${label}.embedding(${JSON.stringify(checked)})`, cap, capacity) });
    },
  });
  return server;
}
