---
"@mercury-fw/core": minor
"@mercury-fw/plugin-types": minor
"@mercury-fw/provider-ollama": minor
"@mercury-fw/model-bench": minor
"@mercury-fw/cli": minor
---

- `ollama({ name, host, capacity, backgroundSlots })` declares an Ollama server; `server.model(name, settings)` and `server.embedding(name)` the models on it
- one queue per server: background work on a model waits for the answers on every other model of the same server
- `capacity` on a model: its own cap, at most the server's
- `ModelServer` in the plugin contract: a server's name, endpoint, capacity, background slots and optional per-minute limits (`ServerLimits`)
- background work waits while a server is over its requests or tokens per minute, and after a 429 for the wait the server asks (with a provider whose errors are the AI SDK's `APICallError`; not `provider-ollama`)
- the start stops on two servers with one name and on one server declared twice, a plugin's own model's included
- the startup log has a line per server, a plugin's own model's included; `system.start` gives each role's server
- `/health` asks each model server once
- `mfw create`: new apps declare their server once and the models on it
- `mfw bench`: a suite's embedding model and its plugins' own models, on the server the model runs on, share that server
- **Breaking:** `ollamaModel` and `ollamaEmbedding` are gone from `@mercury-fw/provider-ollama`: use `ollama({ name })`, then `server.model` and `server.embedding`
- **Breaking:** `host`, `capacity` and `backgroundSlots` are the server's; a model keeps only a `capacity` of its own
- **Breaking:** `ModelServer` replaces `ModelProvider`, and a handle's `server` its `provider`; `language` is `languageModel`, `embedding` is `embeddingModel`, `health()` takes no handle, `ModelDetails` has no `endpoint`
- **Migration:** in `mercury.config.ts`, `const server = ollama({ name: "ollama", capacity: envNumber("OLLAMA_CAPACITY"), backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS") })`, then `ollamaModel(name, settings)` becomes `server.model(name, settings)` without `host`, `capacity` and `backgroundSlots`, and `ollamaEmbedding(name)` becomes `server.embedding(name)`
- **Migration:** a model or an embedding with a `host` of its own goes on a server of its own: one `ollama({ name, host })` per address, with its `capacity` and `backgroundSlots`
- **Migration:** in `bench/models.ts`, `ollamaModel(name, { host, ...settings })` becomes `ollama({ name: "<its name>", host }).model(name, settings)`, one `ollama(...)` per address
