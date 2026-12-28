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
import { declareServer, serverAddress, type DeclaredServer, type ServerEmbeddingOptions, type ServerModelOptions } from "@mercury-fw/plugin-types";
import { loadedContextLength, reachable, showModel } from "./server-api.ts";
import { ollamaSettings } from "./settings.ts";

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
export type OllamaModelOptions = ServerModelOptions;

/** What a server's `embedding` takes besides the name. */
export type OllamaEmbeddingOptions = ServerEmbeddingOptions;

/** An Ollama server, and the models declared on it. */
export type OllamaServer = DeclaredServer;

/** Declares an Ollama server. Throws on no name, no address, or a capacity and background slots that can't work. */
export function ollama({ name, host, capacity, backgroundSlots }: OllamaOptions): OllamaServer {
  const endpoint = serverAddress({ provider: "ollama", engine: "Ollama", name, host, variable: "OLLAMA_HOST" });
  let client: OllamaProvider | undefined;
  const sdk = (): OllamaProvider => (client ??= createOllama({ baseURL: endpoint }));
  return declareServer({
    provider: "ollama",
    name,
    endpoint,
    capacity,
    backgroundSlots,
    languageModel: (handle) => sdk()(handle.name, ollamaSettings(handle.settings)),
    embeddingModel: (handle) => sdk().embeddingModel(handle.name),
    health: async () => ({ ok: await reachable(endpoint) }),
    contextWindow: (handle) => loadedContextLength(endpoint, handle.name),
    details: (handle) => showModel(endpoint, handle.name),
    openAICompatible: (handle) => ({ baseURL: `${endpoint}/v1`, apiKey: "ollama", model: handle.name }),
  });
}
