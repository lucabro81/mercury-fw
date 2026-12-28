# @mercury-fw/wiki

## 0.87.0

### Patch Changes

- Updated dependencies [d005d50]
  - @mercury-fw/plugin-types@0.87.0

## 0.86.0

### Patch Changes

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
- Updated dependencies [c966789]
  - @mercury-fw/plugin-types@0.86.0

## 0.85.0

### Patch Changes

- @mercury-fw/plugin-types@0.85.0

## 0.84.0

### Patch Changes

- @mercury-fw/plugin-types@0.84.0

## 0.83.0

### Patch Changes

- aa78a98: - README: which `mfw create` templates have it
  - @mercury-fw/plugin-types@0.83.0

## 0.82.4

### Patch Changes

- a6fac88: - `package.json` declares the capabilities it needs, uses or provides (`mercury.needs`, `mercury.uses`, `mercury.provides`), which its page on the documentation site shows with the packages on the other side
  - @mercury-fw/plugin-types@0.82.4

## 0.82.3

### Patch Changes

- @mercury-fw/plugin-types@0.82.3

## 0.82.2

### Patch Changes

- 7ed74ff: - README: the package's full documentation (adding it, what it needs in production), also its page on the docs site
  - `package.json`: a `description`
- 7ed74ff: - README: the package's `mfw` command documented in full (`mfw vault`, `mfw qdrant`, `mfw google-chat set-key`, `mfw auth-static new-token`)
- 7ed74ff: - `package.json`: the environment variables the package reads, in `mercury.env`
  - @mercury-fw/plugin-types@0.82.2

## 0.82.1

### Patch Changes

- @mercury-fw/plugin-types@0.82.1

## 0.82.0

### Minor Changes

- a7b8c0a: - declares `mfw vault` (`mercury.commands`): an app has the command when it has the wiki
  - `mfw vault --help` and the help of each subcommand work without a vault

### Patch Changes

- @mercury-fw/plugin-types@0.82.0

## 0.81.0

### Patch Changes

- @mercury-fw/plugin-types@0.81.0

## 0.80.0

### Patch Changes

- @mercury-fw/plugin-types@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/plugin-types@0.79.2

## 0.79.1

### Patch Changes

- @mercury-fw/plugin-types@0.79.1

## 0.79.0

### Patch Changes

- Updated dependencies [7faedea]
  - @mercury-fw/plugin-types@0.79.0

## 0.78.0

### Patch Changes

- Updated dependencies [c3853f8]
  - @mercury-fw/plugin-types@0.78.0

## 0.77.0

### Minor Changes

- 22bb67b: - `wiki({ review: { dreaming: {} } })` adds the dreaming pass at the end of the nightly review: notes used since the last pass, and curated documents the review wrote, checked against the conversations they were used in
  - dreaming sets `status` (`unverified`, `verified`, `contested`), `verified_at` and `evidence` on the notes it checks, rewrites a person's note a conversation contradicts, and opens `curated` and `standard` entries in `review/`
  - with dreaming on, the model tells the person when its answer relies on a note marked `contested` or `unverified`
  - `review.dreaming.k`: how many distinct conversations decide a status, 3 by default
  - with dreaming on, the wiki needs the conversation store (`needs: ["conversationStore"]`) and records the notes each turn read (`onTurnRecord`, in its data folder)
  - `review.at` is optional, `"03:00"` when left out
  - `mfw create`: new apps declare `wiki({ review: { dreaming: {} } })`
  - **Migration:** to turn dreaming on in an existing app, write `const teamWiki = wiki({ review: { dreaming: {} } });` in `mercury.config.ts`
- 63777b4: - notes take `status`, `verified_at`, `evidence` and `validated_at` in their frontmatter
  - the nightly review signs the curated documents it writes `author: mercury-review`
  - `raw/` entries over 64 KiB are left out of the triage, logged; `mfw vault write-raw` refuses them
  - locked notes: `locked: true` in a note's frontmatter, or `wiki({ locked: ["curated/…"] })` for whole folders; the nightly review doesn't change or delete them
  - `notes.promoteCorrection` leaves a standard under a `locked` path alone and resolves `locked`
  - `write_file` takes `locked`, set only when the person asks; left out, a note keeps its lock
  - the nightly review opens an entry in `review/` on a locked note it would have changed (`flag_for_review`)
  - `mfw vault review list|show|accept|reject <id>` decides the entries in `review/`
  - `mfw vault lock|unlock <path>` locks a curated document

### Patch Changes

- 22bb67b: - a curated document the nightly review rewrites keeps one frontmatter (a copy of the old one no longer ends up in its body)
  - @mercury-fw/plugin-types@0.77.0

## 0.76.0

### Patch Changes

- Updated dependencies [6534831]
  - @mercury-fw/plugin-types@0.76.0

## 0.75.0

### Minor Changes

- bcabfa1: - new `@mercury-fw/memory`: `memory({ wiki?, captureEvery? })`, episodic summaries every few messages and on a session's close, facts promoted to the person's `inferred/` notes through the wiki, every turn's messages indexed for `recall_verbatim`, a `session` layer with the last conversation's recap, `summariesOf` for `conversationWindow({ earlier })`; `needs: ["vectorIndex", "embedding"]`; in the framework's fixed group
  - new `@mercury-fw/corrections`: `corrections({ wiki })`, a failed command and a later one that worked in the same turn, kept in `tool_corrections` and promoted to `curated/standards/<tool>-<topic>.md`; `needs: ["vectorIndex", "embedding"]`; in the framework's fixed group
  - `wiki()` returns `notes`: `promoteFact`, `promoteCorrection`, `facts`, the deterministic consolidation into the vault
  - background jobs named `memory:capture`, `memory:archive-index`, `corrections:correction`
  - `SESSION_CAPTURE_MESSAGE_THRESHOLD` is read by `memory()`
  - **Breaking:** the core keeps no long-term memory: no episodic summaries, no facts, no corrections, no `recall_verbatim`, no recap of the last session: declare `memory()` and `corrections()`
  - **Breaking:** no `memory.capture`, `memory.consolidate`, `memory.correction` events in the traces, and no "Noting down something important" status while a conversation is captured; `core.status.remembering`, `core.status.capture-detail`, `core.status.correction-detail` are gone
  - `mfw create` declares `memory({ wiki: teamWiki })` (in `plugins` and in the `default` profile's `layers`), `corrections({ wiki: teamWiki })`, and `conversationWindow({ earlier: longTermMemory })`
  - **Migration:** `bun add @mercury-fw/memory @mercury-fw/corrections`, then in `mercury.config.ts` add `import { memory } from "@mercury-fw/memory";`, `import { corrections } from "@mercury-fw/corrections";`, `const longTermMemory = memory({ wiki: teamWiki });` (declared before the conversation), `conversationWindow({ earlier: longTermMemory })`, `longTermMemory` and `corrections({ wiki: teamWiki })` in `plugins`, and `longTermMemory` in the `layers` of each context profile that should start with the last conversation's recap
  - **Migration:** an app's language files translating `core.status.remembering`, `core.status.capture-detail`, `core.status.correction-detail` can drop them
- 2df58af: - new `@mercury-fw/wiki`: `wiki({ vaultPath?, review? })`, the vault (`WIKI_VAULT_PATH` by default), the tools `list_files`, `read_file`, `grep`, `write_file`, `promote_note`, a `session` layer with `index.md`, the nightly review at `review.at` (`"03:00"` by default, `false` for none); in the framework's fixed group
  - the nightly review's passes are `background.job` events `wiki:review-raw`, `wiki:review-index`, `wiki:review-contradictions`; no `review.pass` event
  - the wiki tools' status lines are `wiki.status.read`, `wiki.status.write`, `wiki.status.search`; `core.status.wiki-read`, `core.status.wiki-write`, `core.status.searching` are gone
  - **Breaking:** the core keeps no wiki: no wiki tools, no wiki text in the system prompt, no wiki index in the primer, no nightly review, `WIKI_VAULT_PATH` no longer required: declare `wiki()`
  - the confirmation notes are kept in the data folder, `confirmations/<key>/<token>.md`; the ones in the vault (`users/<key>/confirmations/`) are copied there at the first start, from `WIKI_VAULT_PATH`
  - an old vault layout's `inferred/confirmations/` stays where it is
  - `resolve_reference` is the core's, offered on every turn
  - **Breaking:** `ChannelHostReads` has no `wikiList`, `wikiRead`, `wikiGrep`
  - **Breaking:** `channel-http` has no `GET /wiki/list`, `/wiki/read`, `/wiki/grep`
  - **Breaking:** confirm-engine's `WriteConfirmationNote` takes no path, and `ConfirmDeps` and the staging deps have no `vaultPath`
  - `mfw create` declares `const teamWiki = wiki()`, in `plugins` and in the `default` profile's `layers`
  - `mfw vault` runs `@mercury-fw/wiki`'s CLI
  - **Migration:** keep `WIKI_VAULT_PATH` set on the first start, so the confirmation notes are copied from the vault
  - **Migration:** an app's language files translating `core.status.wiki-read`, `core.status.wiki-write`, `core.status.searching` translate `wiki.status.read`, `wiki.status.write`, `wiki.status.search` instead
  - **Migration:** `bun add @mercury-fw/wiki`, then in `mercury.config.ts` add `import { wiki } from "@mercury-fw/wiki";`, `const teamWiki = wiki();`, `teamWiki` in `plugins`, and `teamWiki` in the `layers` of each context profile that should read the wiki's index

### Patch Changes

- Updated dependencies [21716af]
- Updated dependencies [4d0c1ed]
- Updated dependencies [bf7b7f3]
  - @mercury-fw/plugin-types@0.75.0
