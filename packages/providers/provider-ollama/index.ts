/**
 * `@mercury-fw/provider-ollama`: models on an Ollama server. An app declares
 * the server once in `mercury.config.ts`, with `ollama({ name, ... })`, and
 * its models on it, with the server's `model` and `embedding`.
 */
export { ollama, type OllamaEmbeddingOptions, type OllamaModelOptions, type OllamaOptions, type OllamaServer } from "./server.ts";
