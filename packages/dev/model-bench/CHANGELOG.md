# @mercury-fw/model-bench

## 0.87.0

### Minor Changes

- d005d50: - `ollama({ name, host, capacity, backgroundSlots })` declares an Ollama server; `server.model(name, settings)` and `server.embedding(name)` the models on it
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

### Patch Changes

- Updated dependencies [d005d50]
  - @mercury-fw/core@0.87.0
  - @mercury-fw/plugin-types@0.87.0
  - @mercury-fw/cli@0.87.0
  - @mercury-fw/cli-engine@0.87.0
  - @mercury-fw/channel-types@0.87.0

## 0.86.0

### Minor Changes

- c966789: - new package `@mercury-fw/provider-ollama`: `ollamaModel` and `ollamaEmbedding`, each with an optional `host` (`OLLAMA_HOST` when left out)
  - `ModelProvider` and `ModelDetails` in the plugin contract; a model handle's `provider` is the provider it's built through
  - the core builds every model through its handle's provider and reads no `OLLAMA_HOST` of its own
  - the startup lines name each model's provider and server
  - `app.contextWindow()` in place of `app.ollamaHost` and `app.ollamaModel`; `createTerminalProvider` takes `contextWindow`
  - `/health`: `modelsReachable`, every declared model asked through its provider, in place of `ollamaReachable`
  - the turn and the wiki's nightly review run on the AI SDK's own `generateText`/`streamText`: no second model call when a turn's text comes back empty after a tool call
  - `mfw create`: new apps depend on `@mercury-fw/provider-ollama` and import `ollamaModel`/`ollamaEmbedding` from it; `.gitignore` names `bench/models.ts`
  - `mfw bench`: the models come from `bench/models.ts`, provider handles under their keys as its default export; a run records each model's provider and endpoint; `train` takes SkillOpt's endpoint from the provider
  - **Breaking:** `@mercury-fw/core` no longer exports `ollamaModel` and `ollamaEmbedding`: import them from `@mercury-fw/provider-ollama`
  - **Breaking:** a model handle's `provider` is a `ModelProvider`, no longer the string `"ollama"`
  - **Breaking:** `mfw bench` no longer reads `bench/models.yaml`: write `bench/models.ts`
  - **Migration:** `bun add @mercury-fw/provider-ollama`, then in `mercury.config.ts` import `ollamaModel` (and `ollamaEmbedding`) from `@mercury-fw/provider-ollama` instead of `@mercury-fw/core`
  - **Migration:** in `src/repl.ts`, pass `contextWindow: app.contextWindow` to `createTerminalProvider` in place of `ollamaHost` and `ollamaModel`
  - **Migration:** `bench/models.yaml` becomes `bench/models.ts`, `export default { "<key>": ollamaModel("<model>", { host: "<its address>", think, temperature, … }) }`, and `bench/models.yaml` becomes `bench/models.ts` in `.gitignore`

### Patch Changes

- Updated dependencies [c966789]
  - @mercury-fw/core@0.86.0
  - @mercury-fw/plugin-types@0.86.0
  - @mercury-fw/cli@0.86.0
  - @mercury-fw/cli-engine@0.86.0
  - @mercury-fw/channel-types@0.86.0

## 0.85.0

### Minor Changes

- 134f2e8: - first version: `mfw bench run`, `compare` and `train`, on the suites in the app's `bench/` and those its packages declare (`mercury.bench`)
  - `defineSuite`, the contract a suite is written with, and `createFakeCli`

### Patch Changes

- Updated dependencies [134f2e8]
  - @mercury-fw/cli@0.85.0
  - @mercury-fw/core@0.85.0
  - @mercury-fw/plugin-types@0.85.0
  - @mercury-fw/channel-types@0.85.0
  - @mercury-fw/cli-engine@0.85.0
