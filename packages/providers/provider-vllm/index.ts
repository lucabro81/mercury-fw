/**
 * `@mercury-fw/provider-vllm`: models and LoRA adapters on a vLLM server. An
 * app declares the server once in `mercury.config.ts`, with
 * `vllm({ name, ... })`, and its models on it, with the server's `model` and
 * `embedding`; an adapter is a model like any other, by the name it's served
 * with.
 */
export { vllm, type VllmEmbeddingOptions, type VllmModelOptions, type VllmOptions, type VllmServer } from "./server.ts";
