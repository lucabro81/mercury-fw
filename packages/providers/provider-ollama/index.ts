/**
 * `@mercury-fw/provider-ollama`: models on an Ollama server. An app declares
 * its models with `ollamaModel` and `ollamaEmbedding` in `mercury.config.ts`;
 * every handle carries the provider the core builds and checks it through.
 */
export { ollamaEmbedding, ollamaModel, type OllamaEmbeddingOptions, type OllamaModelOptions } from "./models.ts";
