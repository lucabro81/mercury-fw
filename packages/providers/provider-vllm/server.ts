/**
 * A vLLM server as an app declares it: `vllm({ name, ... })` gives the
 * server, with its address, its key and how many requests it serves at once,
 * and the models are declared on it, with its `model` and `embedding`. The
 * server is also what the core builds, describes and checks its models
 * through (`ModelServer`), and what they all share the slots of: a LoRA
 * adapter is one more of its models, by the name it's served with.
 *
 * vLLM speaks OpenAI's protocol, so its models are the AI SDK's
 * `@ai-sdk/openai-compatible` ones, with what that protocol has no word for
 * added to each request: whether the model reasons and `top_k`.
 *
 * Its address is `host`, or `VLLM_HOST` when it doesn't say, and never a
 * default. The key of `VLLM_API_KEY` belongs to the server at `VLLM_HOST`: one
 * with its own `host` gets only the key declared next to it, so no server is
 * ever sent another's.
 */
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  declareServer,
  serverAddress,
  type DeclaredServer,
  type ModelSettings,
  type ServerEmbeddingOptions,
  type ServerModelOptions,
} from "@mercury-fw/plugin-types";
import { contextWindowOf, healthy, weightsOf, type VllmAddress } from "./server-api.ts";

/** What `vllm` takes: the server's name in the app, where it is, its key and what it serves at once. */
export type VllmOptions = {
  /** What the app calls the server (`gb10`), in the startup lines, the traces and the errors; unique in the app. */
  name: string;
  /** The server's address, with or without `/v1`; `VLLM_HOST` when left out. */
  host?: string;
  /** The key the server was started with (`--api-key`), none for a server started without. Left out, it's `VLLM_API_KEY`, only for a server at `VLLM_HOST`. */
  apiKey?: string;
  /** How many requests the server serves at once, every model on it counted; 1 when left out. */
  capacity?: number;
  /** How many of those the work nobody waits on may take at once; 1 when left out. */
  backgroundSlots?: number;
};

/** What a server's `model` takes besides the name: how the model generates, and its own cap. */
export type VllmModelOptions = ServerModelOptions;

/** What a server's `embedding` takes besides the name. */
export type VllmEmbeddingOptions = ServerEmbeddingOptions;

/** A vLLM server, and the models declared on it. */
export type VllmServer = DeclaredServer;

/** The key a server is asked with: its own, or `VLLM_API_KEY` when its address too comes from the environment; none when that's empty. */
function keyOf({ host, apiKey }: Pick<VllmOptions, "host" | "apiKey">): string | undefined {
  const key = apiKey ?? (host === undefined ? process.env.VLLM_API_KEY : undefined);
  return key?.trim() || undefined;
}

/**
 * A request's `body` with the model's settings: one the call set itself stays
 * the call's. Whether the model reasons is always said, since models differ
 * in what they do when nobody says.
 */
function withSettings(body: Record<string, unknown>, { think, temperature, topP, topK }: ModelSettings): Record<string, unknown> {
  return {
    ...body,
    temperature: body.temperature ?? temperature,
    top_p: body.top_p ?? topP,
    top_k: body.top_k ?? topK,
    chat_template_kwargs: { enable_thinking: think ?? true, ...(body.chat_template_kwargs as Record<string, unknown> | undefined) },
  };
}

/** Declares a vLLM server. Throws on no name, no address, or a capacity and background slots that can't work. */
export function vllm({ name, host, apiKey, capacity, backgroundSlots }: VllmOptions): VllmServer {
  const endpoint = serverAddress({ provider: "vllm", engine: "vLLM", name, host, variable: "VLLM_HOST" }).replace(/\/v1$/, "");
  const server: VllmAddress = { endpoint, apiKey: keyOf({ host, apiKey }) };
  /** The AI SDK's provider for this server; a language model's own takes the settings of each of its requests. */
  const sdk = (settings?: ModelSettings) =>
    createOpenAICompatible({
      name: "vllm",
      baseURL: `${endpoint}/v1`,
      apiKey: server.apiKey,
      // Without it vLLM leaves the tokens out of a streamed answer.
      includeUsage: true,
      // vLLM holds an answer to the schema it's given.
      supportsStructuredOutputs: true,
      ...(settings === undefined ? {} : { transformRequestBody: (body: Record<string, unknown>) => withSettings(body, settings) }),
    });
  return declareServer({
    provider: "vllm",
    name,
    endpoint,
    capacity,
    backgroundSlots,
    languageModel: (handle) => sdk(handle.settings).languageModel(handle.name),
    embeddingModel: (handle) => sdk().embeddingModel(handle.name),
    health: async () => ({ ok: await healthy(server) }),
    contextWindow: (handle) => contextWindowOf(server, handle.name),
    details: async (handle) => ({ weights: await weightsOf(server, handle.name) }),
    openAICompatible: (handle) => ({ baseURL: `${endpoint}/v1`, apiKey: server.apiKey ?? "none", model: handle.name }),
  });
}
