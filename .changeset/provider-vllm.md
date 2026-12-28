---
"@mercury-fw/provider-vllm": minor
"@mercury-fw/plugin-types": minor
"@mercury-fw/model-bench": minor
"@mercury-fw/provider-ollama": patch
"@mercury-fw/core": patch
"@mercury-fw/kit": patch
"@mercury-fw/cli": patch
---

- new package `@mercury-fw/provider-vllm`: `vllm({ name, host, apiKey, capacity, backgroundSlots })` declares a vLLM server, its `model` and `embedding` the models on it, LoRA adapters included (`VLLM_HOST`, `VLLM_API_KEY`)
- `declareServer` and `serverAddress` in `@mercury-fw/plugin-types` and `@mercury-fw/kit`, for writing a provider package
- `ModelDetails.weights`: where a model's weights come from
- `mfw bench`: a run records its model's weights, the scorecard and `compare` show them
- `mfw local-packages` packs `@mercury-fw/provider-vllm`
