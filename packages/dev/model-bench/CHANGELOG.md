# @mercury-fw/model-bench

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
