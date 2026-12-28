# @mercury-fw/cli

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
  - @mercury-fw/kit@0.87.0
  - @mercury-fw/utils@0.87.0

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
  - @mercury-fw/kit@0.86.0
  - @mercury-fw/utils@0.86.0

## 0.85.0

### Minor Changes

- 134f2e8: - `mfw create`: a Development group in the list, with `model-bench` and `bench-jira`, written to `devDependencies`
  - `mfw create`: `bench/models.yaml` in the new app's `.gitignore`
  - **Migration:** to use `mfw bench` in an existing app, `bun add -d @mercury-fw/model-bench` and add `bench/models.yaml` to its `.gitignore`

### Patch Changes

- @mercury-fw/core@0.85.0
- @mercury-fw/kit@0.85.0
- @mercury-fw/utils@0.85.0

## 0.84.0

### Minor Changes

- 12d87f9: - `mfw create`: `context-files` in the package list, in place of `conversation-window` (ticking one disables the other)
  - `mfw create`: templates `complete-context-files`, `knowledge-base-context-files`, `jira-assistant-context-files`, `web-researcher-context-files`: their base with `context-files` in place of `conversation-window`

### Patch Changes

- @mercury-fw/core@0.84.0
- @mercury-fw/kit@0.84.0
- @mercury-fw/utils@0.84.0

## 0.83.0

### Minor Changes

- aa78a98: - **Breaking:** `mfw create` starts from a template, `--template`: `minimal`, `conversational`, `complete`, `knowledge-base`, `jira-assistant`, `web-researcher`; `--starter` is gone: use `--template`
  - **Breaking:** `--channels`, `--plugins`, `--auth` and `--directory` are gone: `--packages` takes catalog packages by name without the scope (`channel-http`, `plugin-jira`, `zitadel-directory`), what they need coming along
  - **Breaking:** a new app is `minimal` (the HTTP channel and `auth-static`) unless a template says otherwise; the memory packages, `store-qdrant` and `trace-jsonl` come with `complete`
  - the wizard asks the template, the names, role and remote only for `minimal`, then "Add packages?": a list of the whole catalog that ticks what a package needs and keeps out what clashes
  - `mfw create` reads what each package declares (`mercury.env`, `mercury.needs`, `mercury.uses`, `mercury.provides`) from the registry; a package it doesn't have yet is left out with a warning, an unreachable registry stops `create`
  - the env example takes each package's variables from its `package.json`, the embedding model only when a package needs one
  - the compose file names the app's image, `image: ${MERCURY_IMAGE:-<app>}` next to `build: .`, and pulls it on a server with `MERCURY_IMAGE` set; `MERCURY_IMAGE` in the env example
  - the compose file, the Dockerfile and the README hold only what the chosen packages need (Qdrant, the wiki's vault and git, the CLI credentials volume)
  - **Migration:** to pull the image on a server with the app's own compose file, add `image: ${MERCURY_IMAGE:-<app>}` under the `mercury` service's `build: .`

### Patch Changes

- Updated dependencies [aa78a98]
  - @mercury-fw/core@0.83.0
  - @mercury-fw/kit@0.83.0
  - @mercury-fw/utils@0.83.0

## 0.82.4

### Patch Changes

- @mercury-fw/core@0.82.4
- @mercury-fw/kit@0.82.4
- @mercury-fw/utils@0.82.4

## 0.82.3

### Patch Changes

- Updated dependencies [f5b69cf]
- Updated dependencies [f5b69cf]
  - @mercury-fw/kit@0.82.3
  - @mercury-fw/utils@0.82.3
  - @mercury-fw/core@0.82.3

## 0.82.2

### Patch Changes

- 7ed74ff: - `mfw create` with the ZITADEL directory: `ZITADEL_AUTH_PROVIDER` in the env example
  - README: the commands of the app's packages (`mfw vault`, `mfw qdrant`, `mfw google-chat`, `mfw auth-static`) explained in their packages' READMEs, listed on the docs site
- Updated dependencies [7ed74ff]
  - @mercury-fw/kit@0.82.2
  - @mercury-fw/core@0.82.2
  - @mercury-fw/utils@0.82.2

## 0.82.1

### Patch Changes

- 8a9ab6b: - `mfw create`: the example env file's comment on `AUTH_STATIC_TOKENS` points at `mfw auth-static new-token`
  - README: `mfw auth-static new-token` among the packages' commands
  - @mercury-fw/core@0.82.1
  - @mercury-fw/kit@0.82.1
  - @mercury-fw/utils@0.82.1

## 0.82.0

### Minor Changes

- a7b8c0a: - packages add `mfw` commands: `mercury.commands` in their `package.json` (`script`, `description`, `runsIn: "host" | "container"`), read from the app's dependencies and devDependencies, its own plugins included
  - `mfw` hands a package's command everything typed after its name; a `host` command runs from the current folder with `MFW_APP_DIR` set to the app's folder
  - `mfw --help` lists them under "Commands from the app's packages"; `mfw <command> --help` runs on the host, never in a container
  - a malformed declaration, one of `mfw`'s own names, a name two packages declare, or a `container` command from a devDependency stops every `mfw` command in the app, listing the problems
  - an unknown command names the app's dependencies not installed yet
  - `mfw vault`, `mfw qdrant` and `mfw google-chat` now come from `@mercury-fw/wiki`, `@mercury-fw/store-qdrant` and `@mercury-fw/channel-google-chat`
  - **Breaking:** `mfw memory` is `mfw qdrant`, same subcommands
  - **Migration:** for `mfw google-chat set-key`, update `@mercury-fw/channel-google-chat` to 0.14.0 or later

### Patch Changes

- @mercury-fw/core@0.82.0
- @mercury-fw/kit@0.82.0
- @mercury-fw/utils@0.82.0

## 0.81.0

### Minor Changes

- 7bae05e: - `mfw create --starter <id>`: an agent set up for a task, `knowledge-base` (Confluence), `jira-assistant` (Jira) or `web-researcher` (web search): its plugins, its role, an e2e test in `e2e/<id>.e2e.ts`, a section of the README
  - `mfw create` asks what the agent is for, a starter or nothing, and pre-fills from it

### Patch Changes

- @mercury-fw/core@0.81.0
- @mercury-fw/kit@0.81.0
- @mercury-fw/utils@0.81.0

## 0.80.0

### Minor Changes

- 4ae08df: - `mfw create`: new apps get an `AGENTS.md` and the `mercury-plugin` skill (`.claude/skills/`, `.agents/skills/`), for a coding assistant working on the app and writing its plugins
  - `mfw agent-files`: writes them into an existing app, keeping any file already there
  - kit README: a minimal plugin, sections, and the way to start one (`mfw plugin create`)
  - **Migration:** to give an existing app `AGENTS.md` and the `mercury-plugin` skill, run `mfw agent-files` in it
- adf660d: - `mfw plugin create <kind> <name>`: writes a working plugin of the app's own under `plugins/<name>`, with its tests and a README, declares it in `package.json` and in `mercury.config.ts` (or prints the lines to add), runs `bun install`
  - kinds: `tool`, `cli` (`--cli-binary`, `--cli-repo`, `--cli-version`), `memory`, `context-strategy`, `channel`, `auth`, `directory`, `trace-sink`, `vector-index`, `conversation-store`

### Patch Changes

- Updated dependencies [4ae08df]
- Updated dependencies [adf660d]
  - @mercury-fw/kit@0.80.0
  - @mercury-fw/core@0.80.0
  - @mercury-fw/utils@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/core@0.79.2
- @mercury-fw/utils@0.79.2

## 0.79.1

### Patch Changes

- Updated dependencies [63b8f83]
  - @mercury-fw/core@0.79.1
  - @mercury-fw/utils@0.79.1

## 0.79.0

### Patch Changes

- Updated dependencies [7faedea]
  - @mercury-fw/core@0.79.0
  - @mercury-fw/utils@0.79.0

## 0.78.0

### Patch Changes

- Updated dependencies [c3853f8]
  - @mercury-fw/core@0.78.0
  - @mercury-fw/utils@0.78.0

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

- @mercury-fw/core@0.77.0
- @mercury-fw/utils@0.77.0

## 0.76.0

### Minor Changes

- 6534831: - `output` in `mercury.config.ts`: `"text"` (the default), `{ tool: toolOf(plugin, name) }` (that tool's whole result ends the turn) or `{ schema }` (an object matching the schema)
  - `output.validate` checks each value, its error told to the model; `output.retries` (default 2) is how many times the model tries again
  - a turn with no accepted output fails with `TurnOutputError` (`code`: `output-missing`, `output-invalid`, `output-tool-unavailable`; `attempts`, `lastError`), recognized with `isTurnOutputError`
  - with `output: { schema }` and no plugin tools on the turn, one call bound to the schema; with plugin tools, the tools first, then one call bound to the schema
  - with an output other than text: no answer streamed, no post-turn guards, no displays appended, an opening turn says nothing; the conversation keeps the value as indented JSON
  - `toolOf`, `TurnOutputConfig`, `Validate`, `OutputVerdict` exported by `@mercury-fw/core`
  - `ChannelPlugin.outputs` declares the outputs a channel takes besides text (`channelOutputs`); an agent whose `output` a channel doesn't take doesn't start
  - `ChannelPlugin<O>`: a channel's type says the outputs it takes (`ChannelPlugin<"tool" | "schema">`, a plain `ChannelPlugin` text only), and `defineMercuryConfig` refuses an `output` one of the `channels` doesn't take; a channel declaring `outputs` besides text is typed `ChannelPlugin<…>` with them
  - with `output: { tool }` and the tool also offered as Mercury (`<name>AsSelf`), the model asked to call it is told about both
  - `FinalizeInfo.output`: a turn's `{ mode, value }`, beside the value as indented JSON
  - `TurnRecordOfTurn.answer.output`, with the types `OutputMode` and `TurnOutput`
  - a `turn.output` trace event: mode, attempts, outcome
  - channel-http takes `tool` and `schema` outputs: `final` carries `output`, a `TurnOutputError` is an `error` event with `code`, `attempts`, `lastError`
  - channel-http needs the framework at 0.76 or later (peer range raised)
  - `mfw e2e` on HTTP: a turn's `output` and `outputError`, checked with `expect.output(match?)` and `expect.outputError(code?)`

### Patch Changes

- Updated dependencies [4fe860d]
- Updated dependencies [6534831]
  - @mercury-fw/core@0.76.0
  - @mercury-fw/utils@0.76.0

## 0.75.0

### Minor Changes

- 21716af: - new `@mercury-fw/archive`: `archive()`, every conversation word for word in the conversation store, from each turn's and resolved confirmation's record, never the operator's; `needs: ["conversationStore"]`; in the framework's fixed group
  - new `@mercury-fw/titles`: `titles()`, each conversation's generated title after the first turn the person wrote, as the `titles:title` job on the background model, never replacing the person's; `needs: ["conversationStore"]`; in the framework's fixed group
  - new `@mercury-fw/profile`: `profile()`, the tools `set_preferred_name`, `set_time_zone`, `set_preferred_language` and the system prompt's lines on the name, on `ctx.profiles`; in the framework's fixed group
  - plugin contract: `onTurnRecord(record)`, every turn the model ran (`outcome` `"done"`, `"cancelled"`, `"failed"`) and every resolved confirmation, as a `TurnRecord` (`TurnRecordOfTurn`, `TurnRecordOfConfirmation`)
  - plugin contract: `archivedMessages(record)`, the messages an archive keeps of a record, in the `StoredMessage` shape
  - `plugin.hook` events for `onTurnRecord`
  - a conversation store declared with no plugin needing it is a line in the log at startup
  - an opening turn tells the model to save the person's name only when it has `set_preferred_name`
  - the person's archived message is timestamped when its turn started running, the answer when the turn ended
  - **Breaking:** the core no longer writes the archive, titles conversations or offers `set_preferred_name`, `set_time_zone`, `set_preferred_language`: declare `archive()`, `titles()`, `profile()`
  - **Breaking:** no `title` event in the traces: a title is the `titles:title` `background.job`; an archive write that fails is a failed `plugin.hook`, no `system.error` with area `archive`
  - `mfw create` declares `archive()`, `titles()`, `profile()` in `plugins`
  - **Migration:** `bun add @mercury-fw/archive @mercury-fw/titles @mercury-fw/profile`, then in `mercury.config.ts` add `import { archive } from "@mercury-fw/archive";`, `import { titles } from "@mercury-fw/titles";`, `import { profile } from "@mercury-fw/profile";` and `archive(), titles(), profile()` to `plugins`
- 4d0c1ed: - new `@mercury-fw/conversation-window`: `conversationWindow({ maxChars?, overflow?, reopen?, earlier? })`, the conversation a context profile keeps, with `recall_tool_calls`
  - **Breaking:** the core keeps no conversation of its own: a profile without `conversation` reads only the current message. **Migration:** `bun add @mercury-fw/conversation-window`, add `const conversation = conversationWindow();` (from `@mercury-fw/conversation-window`), put `conversation` in `plugins` and `context: { profiles: { default: { conversation, layers: [], budget: { maxChars: 8000 } } } }` in `mercury.config.ts` (or `conversation` in each profile you already have); without a `conversationStore`, use `conversationWindow({ reopen: false })`, or the app doesn't start
  - **Breaking:** `SESSION_RESUME_MAX_CHARS` is gone. **Migration:** `conversationWindow({ reopen: { maxChars } })`
  - `recall_tool_calls` and its prompt text come from `conversation-window`; its status line is `conversation-window.status.recall`, and `core.status.memory` and `core.status.call-history` are gone
  - a summary that fails no longer fails the turn: the window stays as it was and the next message tries again
  - `Conversation.addUserMessage` and `addAssistantMessage` may resolve to a `CompressionReport`, recorded as `history.compressed`
  - `formatTurnStamp` in the plugin contract
  - `mfw create`: new apps declare `conversationWindow()` and name it in the `default` profile
  - `HTTP_SURFACE_RESUME_MAX_CHARS` unset: the conversation window's own budget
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
- Updated dependencies [bcabfa1]
- Updated dependencies [bf7b7f3]
- Updated dependencies [2df58af]
  - @mercury-fw/core@0.75.0
  - @mercury-fw/utils@0.75.0

## 0.74.0

### Patch Changes

- Updated dependencies [9c78729]
- Updated dependencies [52c8130]
- Updated dependencies [c7a0a56]
  - @mercury-fw/core@0.74.0
  - @mercury-fw/utils@0.74.0

## 0.73.0

### Minor Changes

- a8e2fe9: - the work nobody waits on (titles, memory captures, corrections, the archive's index, the nightly review) waits for the model: it runs only in the requests the turns leave free of the model's `capacity`, one model call at a time, titles, corrections and the archive's index first
  - `ollamaModel(name, { backgroundSlots })`: how many of the model's requests that work may take at once; 1 when left out, below `capacity` when it's above 1
  - a turn's corrections, its threshold capture and its message's indexing no longer hold the conversation's next turn
  - a model of a plugin's own (`ctx.modelFor`) goes through the same queue
  - `background.job` in the traces: each piece of that work that called a model, its models, model calls, time waited, time taken, and whether it was done, failed or dropped at stop
  - `mfw create`: `backgroundSlots` read from `OLLAMA_BACKGROUND_SLOTS`, in the env example
  - **Migration:** to set it from the environment, add `backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),` to the turn model's `ollamaModel(...)` in `mercury.config.ts`
- fb1f30a: - conversation-store contract: `ConversationStorePlugin`, `ConversationStore`, `StoredMessage`, `StoredTitle`, `CONVERSATION_STORE_API_VERSION`
  - `conversationStore` in `mercury.config.ts`: where every conversation's messages and title are kept
  - **Breaking:** without `conversationStore` nothing is archived: no reopened or listed conversations, no titles, no `recall_verbatim`
  - `qdrantConversations()` in `@mercury-fw/store-qdrant`: messages in `conversation_messages` (`QDRANT_MESSAGES_COLLECTION`), titles in `conversation_titles` (`QDRANT_TITLES_COLLECTION`); on start, copies the messages of `verbatim_archive` into `conversation_messages` once, marking the copy done only when all are in
  - `@mercury-fw/core` no longer depends on `@qdrant/js-client-rest` and no longer reads `QDRANT_URL`
  - **Breaking:** `GET /health` (HTTP): `conversationStoreReachable` and `vectorIndexReachable` (`null` when not declared) instead of `qdrantReachable`
  - **Breaking:** channel contract 7: `ChannelHostReads.conversation`, `conversations` and `memoryScroll` optional, given only with a conversation store / a vector index; channels written for contract 6 are refused
  - `channel-http`, `channel-google-chat`: channel contract 7, framework 0.73 or later
  - `channel-http`: `/conversation`, `/conversations` (`GET`, `PATCH`) only with a conversation store, `/memory/scroll` only with a vector index; `404` otherwise
  - `system.start` trace event: `conversationStore` (`declared`, `active`)
  - `mfw create`: new apps declare `conversationStore: qdrantConversations()`
  - **Migration:** in `mercury.config.ts`, import `qdrantConversations` from `@mercury-fw/store-qdrant` and add `conversationStore: qdrantConversations(),`; upgrade `@mercury-fw/channel-http` and `@mercury-fw/channel-google-chat` with the framework; a UI reading `qdrantReachable` from `/health` reads the two new fields
- 4a00b0c: - **Breaking:** new required `MERCURY_DATA_PATH`, the folder for Mercury's own state (account links, profiles, plugins' `dataDir`, traces, `trace-secret`), no longer in the vault's `.mercury/`; the start stops without it
  - first start with an empty data folder copies the vault's `.mercury/` into it, leaving the original in place; a failed copy is undone and stops the start
  - `system.migrated` trace event when that copy happens
  - `mfw identity` reads the links from `MERCURY_DATA_PATH`
  - `mfw reset wiki` no longer deletes links, profiles and traces
  - `mfw reset data` deletes the `mercury-data` volume
  - `mfw create`: new apps get a `mercury-data` volume mounted at `/app/data` and `MERCURY_DATA_PATH=/app/data`
  - **Migration:** in `Dockerfile`, add `/app/data` to the `mkdir -p` and the `chown mercury:mercury` of the volumes' mount points; in `docker-compose.yml`, add `- mercury-data:/app/data` to the `mercury` service's `volumes` and `mercury-data:` with `name: <app>_mercury-data` under the top-level `volumes`; in `.env`, add `MERCURY_DATA_PATH=/app/data`; then `mfw start`
- 40fde6b: - `ollamaModel(name, settings?)` and `ollamaEmbedding(name, { capacity }?)` declare a model; `capacity`, how many requests its server answers at once, 1 when left out
  - `models` in `mercury.config.ts`: `turn` (required), `background` (titles, memory captures, corrections, nightly review; the turn's when left out), `embedding`
  - a `vectorIndex` without `models.embedding` stops the start
  - `ctx.modelFor(handle)` in a plugin's `build()`: the model of a handle the plugin was given in its configuration
  - `system.start` carries `models` (each role's name and capacity) instead of `model` and `modelSettings`
  - the startup log names each role's model
  - `mfw create`: the config declares `main` from `OLLAMA_MODEL` and its settings, and `models` with `turn` and `embedding`; `OLLAMA_CAPACITY` in the env example
  - **Breaking:** `model` is gone from `mercury.config.ts`, and the core no longer reads `OLLAMA_MODEL` or `OLLAMA_EMBEDDING_MODEL`: declare the models in `models`
  - **Migration:** in `mercury.config.ts`, import `ollamaEmbedding` and `ollamaModel` from `@mercury-fw/core`, add above the config `const main = ollamaModel(process.env.OLLAMA_MODEL, { think: envBoolean("OLLAMA_THINK", true), temperature: envNumber("OLLAMA_TEMPERATURE"), topP: envNumber("OLLAMA_TOP_P"), topK: envNumber("OLLAMA_TOP_K"), capacity: envNumber("OLLAMA_CAPACITY") });`, and replace the `model: { ... }` section with `models: { turn: main, embedding: ollamaEmbedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text") },`; `OLLAMA_CAPACITY` is optional
- b634bd1: - vector-index contract: `VectorIndexPlugin`, `VectorIndex`, `VectorPoint`, `VectorSpaceSpec`, `VectorWhere`, `VECTOR_INDEX_API_VERSION`
  - `vectorIndex` in `mercury.config.ts`: where episodes, semantic facts, procedural corrections and `recall_verbatim`'s search are kept
  - **Breaking:** without `vectorIndex` there is no long-term memory: no conversation summaries, no corrections, no `recall_verbatim` (tool and prompt), idle conversations closed without a summary
  - new package `@mercury-fw/store-qdrant`: `qdrantIndex()`, Qdrant at `QDRANT_URL`, each space the collection of the same name or the one its `QDRANT_*_COLLECTION` names
  - the memory's vector length comes from the embedding model at startup; `QDRANT_*_VECTOR_SIZE` no longer read
  - `GET /memory/scroll` (HTTP) takes the index's space name (`episodic_memory`, `semantic_facts`, `verbatim_archive`), not the `QDRANT_*_COLLECTION` name
  - `system.start` trace event: `vectorIndex` (`declared`, `active`)
  - `mfw memory` runs the memory CLI of `@mercury-fw/store-qdrant`
  - `mfw create`: new apps declare `vectorIndex: qdrantIndex()` and depend on `@mercury-fw/store-qdrant`
  - **Migration:** add `@mercury-fw/store-qdrant` to the app's dependencies, at the framework's version; in `mercury.config.ts`, `import { qdrantIndex } from "@mercury-fw/store-qdrant";` and `vectorIndex: qdrantIndex(),`; `QDRANT_*_VECTOR_SIZE` can go from `.env`

### Patch Changes

- Updated dependencies [a8e2fe9]
- Updated dependencies [fb1f30a]
- Updated dependencies [4a00b0c]
- Updated dependencies [40fde6b]
- Updated dependencies [b634bd1]
  - @mercury-fw/core@0.73.0
  - @mercury-fw/utils@0.73.0

## 0.72.0

### Minor Changes

- 468cb12: - `mfw create`: new apps declare `traces: { sink: jsonlTraces(), level: "meta" }` and depend on `@mercury-fw/trace-jsonl`
  - **Migration:** to record traces, `bun add @mercury-fw/trace-jsonl` at the framework's version, add `import { jsonlTraces } from "@mercury-fw/trace-jsonl";` and `traces: { sink: jsonlTraces(), level: "meta" },` to `mercury.config.ts`, then in `src/index.ts` pass `tracer: app.tracer` to `loadChannels` and `await app.tracer.flush();` before `process.exit(0)` in `shutdown`

### Patch Changes

- Updated dependencies [468cb12]
  - @mercury-fw/core@0.72.0
  - @mercury-fw/utils@0.72.0

## 0.71.0

### Patch Changes

- Updated dependencies [2b08f7e]
  - @mercury-fw/core@0.71.0
  - @mercury-fw/utils@0.71.0

## 0.70.0

### Patch Changes

- Updated dependencies [07d1ef6]
  - @mercury-fw/core@0.70.0
  - @mercury-fw/utils@0.70.0

## 0.69.0

### Patch Changes

- Updated dependencies [9e2fbe4]
  - @mercury-fw/core@0.69.0
  - @mercury-fw/utils@0.69.0

## 0.68.0

### Patch Changes

- Updated dependencies [148417b]
  - @mercury-fw/core@0.68.0
  - @mercury-fw/utils@0.68.0

## 0.67.0

### Patch Changes

- Updated dependencies [c4f4fd3]
  - @mercury-fw/core@0.67.0
  - @mercury-fw/utils@0.67.0

## 0.66.0

### Minor Changes

- f21aed8: - add `model` to `mercury.config.ts`: `think`, `temperature`, `topP`, `topK` for the main model, every call on it; a field left out uses the model's own value
  - export `envNumber` and `envBoolean`: a config field's value from an environment variable, with a fallback
  - the startup log names the model and its settings (`[model] <name>: think on, temperature 0.2`)
  - `mfw create`: new apps declare `model` from `OLLAMA_THINK`, `OLLAMA_TEMPERATURE`, `OLLAMA_TOP_P`, `OLLAMA_TOP_K`, listed empty in the env example
  - **Breaking:** the core no longer reads `OLLAMA_THINK`: set `model.think` in the config
  - **Migration:** add to `mercury.config.ts` `import { envBoolean, envNumber } from "@mercury-fw/core";` and `model: { think: envBoolean("OLLAMA_THINK", true), temperature: envNumber("OLLAMA_TEMPERATURE"), topP: envNumber("OLLAMA_TOP_P"), topK: envNumber("OLLAMA_TOP_K") },`; add `OLLAMA_TEMPERATURE=`, `OLLAMA_TOP_P=`, `OLLAMA_TOP_K=` to the env example

### Patch Changes

- Updated dependencies [f21aed8]
  - @mercury-fw/core@0.66.0
  - @mercury-fw/utils@0.66.0

## 0.65.1

### Patch Changes

- 9b2e1bf: - `mfw create`: the comment above the config's `version` and the app's README say what it shows, and no longer how to move the number: that's the app's own business.
  - The `version` field's description says Mercury never changes it, with no advice on who does.
- Updated dependencies [9b2e1bf]
  - @mercury-fw/core@0.65.1
  - @mercury-fw/utils@0.65.1

## 0.65.0

### Minor Changes

- 7a76257: - `mfw create`: the new app's `mercury.config.ts` declares its version, the one in its `package.json` (`version: pkg.version`), with a comment on what it shows and what it doesn't; the app's README says the same.

### Patch Changes

- Updated dependencies [7a76257]
  - @mercury-fw/core@0.65.0
  - @mercury-fw/utils@0.65.0

## 0.64.0

### Patch Changes

- Updated dependencies [f4b6532]
  - @mercury-fw/core@0.64.0
  - @mercury-fw/utils@0.64.0

## 0.63.0

### Patch Changes

- Updated dependencies [b26388b]
  - @mercury-fw/core@0.63.0
  - @mercury-fw/utils@0.63.0

## 0.62.0

### Minor Changes

- 96eb1a8: - `mfw create` offers the Confluence plugin (`--plugins confluence`), wrapped in the formatter with a starting rule for its search results and one for a page's children, and their empty texts in `locales/en.json`.

### Patch Changes

- @mercury-fw/core@0.62.0
- @mercury-fw/utils@0.62.0

## 0.61.0

### Patch Changes

- Updated dependencies [1e7fdeb]
  - @mercury-fw/core@0.61.0
  - @mercury-fw/utils@0.61.0

## 0.60.0

### Minor Changes

- 4ac0457: Scaffolded apps now install with Bun's isolated linker (the default when workspaces are present). The Dockerfile's PATH step follows symlinks (`find -L`) so the CLI plugins' binaries are linked as before. The `bunfig.toml` that forced the hoisted layout is gone from new apps; existing apps keep theirs.

### Patch Changes

- @mercury-fw/core@0.60.0
- @mercury-fw/utils@0.60.0

## 0.59.2

### Patch Changes

- f631dd5: README: a link to the package's page on Mercury's documentation site (https://lucabro81.github.io/mercury-fw/), published from this release on. The HTTP channel's README points to the HTTP API reference there, and the core's memory section to the page that explains it.
- Updated dependencies [f631dd5]
- Updated dependencies [3b67dd6]
  - @mercury-fw/core@0.59.2
  - @mercury-fw/utils@0.59.2

## 0.59.1

### Patch Changes

- 44f2540: Inside an app, `mfw --version` and `mfw --help` (and a bare `mfw`) come from the app's own CLI too when the global one is another version, like every app command: before, they stayed the global one's, so `mfw --version` there showed the global version and a mismatch with the app's went unnoticed. The line saying it hands over names both versions (`mfw 0.53.2: running the app's 0.58.0`). `create` and `upgrade` stay the global CLI's. It's the global `mfw` that hands over, so this takes effect once it's updated: `mfw upgrade`.
  - @mercury-fw/core@0.59.1
  - @mercury-fw/utils@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [7c9a038]
  - @mercury-fw/core@0.59.0
  - @mercury-fw/utils@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [e3eb49d]
  - @mercury-fw/core@0.58.0
  - @mercury-fw/utils@0.58.0

## 0.57.0

### Minor Changes

- 377ce2a: `mfw create` gives the app a place for plugins of its own: `plugins/<name>`, each a package, as a workspace of the app (`"workspaces": ["plugins/*"]` in `package.json`), listed in `dependencies` as `workspace:*` and declared in `mercury.config.ts`. A `bunfig.toml` keeps Bun's hoisted `node_modules`: with a workspaces key Bun would switch to its isolated linker, whose `node_modules` is made of links. The Dockerfile copies `bunfig.toml` with `package.json`, then `plugins/` before `bun install`, so a plugin's postinstall finds its own scripts, and puts on PATH the binaries a plugin's postinstall writes to its `bin/`, as it does for the framework's packages. `.dockerignore` leaves out every `node_modules`, a plugin's own included, and the binaries a plugin's postinstall wrote on the host, which `.gitignore` keeps out of the repository too. `package.json` gets a `test` script (`bun test`), which runs the plugins' tests too.

  An existing app keeps working as it is. To give it the same place:

  1. In `package.json`, add `"workspaces": ["plugins/*"]` and `"test": "bun test"` under `scripts`.
  2. Add a `bunfig.toml` next to it:

     ```toml
     [install]
     linker = "hoisted"
     ```

  3. In the `Dockerfile`, change `COPY --chown=mercury:mercury package.json bun.lock* ./` to `COPY --chown=mercury:mercury package.json bun.lock* bunfig.toml ./`, add `COPY --chown=mercury:mercury plugin[s] ./plugins/` right after `COPY --chown=mercury:mercury .pack[s] ./.packs/`, and replace the line `RUN find /app/node_modules -path '*/@mercury-fw/*/bin/*' -type f -exec ln -sf {} /usr/local/bin/ \;` with:

     ```dockerfile
     RUN mkdir -p /app/plugins \
       && find /app/node_modules/@mercury-fw /app/plugins -mindepth 3 -maxdepth 3 -path '*/bin/*' -type f -exec ln -sf {} /usr/local/bin/ \;
     ```

  4. In `.dockerignore`, change `node_modules` to `**/node_modules` and add `plugins/*/bin`.
  5. In `.gitignore`, add `plugins/*/bin`.

### Patch Changes

- @mercury-fw/core@0.57.0
- @mercury-fw/utils@0.57.0

## 0.56.0

### Patch Changes

- 1126106: Every turn tells the model when and where the person wrote it.

  - Each message reaches the model after a line with the weekday, date, time and time zone it was written in (`[Wednesday 2026-10-21 14:32 Europe/Rome]`), and the system prompt says what that line is. The conversation's archive and what a UI shows of it keep the message as written.
  - A resumed conversation's messages come back stamped from the archive's timestamps.
  - The Layer 1 summary keeps when things were said; the episodic summary quotes a date only from those lines, never guessing one. The semantic-fact extractor and the capture card's preview leave the line out.
  - The time zone, always an IANA name (`Europe/Rome`), is the one the person saved, else the one their client is in when the channel passes it on, else the new `i18n.timeZone` in `mercury.config.ts`, else the machine's. A `timeZone` that isn't a zone's name stops the start.
  - The person saves theirs by telling the assistant (the new `set_time_zone` tool), or from a channel's settings.
  - Channel contract: `InboundTurn.timeZoneHint`, and `ctx.settings.setTimeZone` for a channel with a settings area; `reads.me` also returns the saved `timeZone`. Both are optional additions: the contract version stays 6.
  - HTTP channel: the `X-Time-Zone` header on `POST /turn` (allowed by CORS), `timeZone` in `GET /me`, and `PATCH /me` with `{ timeZone }` to save it. Needs the framework at 0.56 or later; an older core ignores the header and offers no `PATCH /me`.
  - Google Chat channel: the client's time zone (`common.timeZone`), when the event carries it, on messages and on the turn a click resumes.

  To set a default for an app's people, add `timeZone: "Europe/Rome"` (their zone) to `i18n` in `mercury.config.ts`; without it the machine's zone is used, often UTC inside a container.

- Updated dependencies [1126106]
  - @mercury-fw/core@0.56.0
  - @mercury-fw/utils@0.56.0

## 0.55.0

### Patch Changes

- Updated dependencies [eac72fa]
  - @mercury-fw/core@0.55.0
  - @mercury-fw/utils@0.55.0

## 0.54.0

### Minor Changes

- ebde9e2: The texts a person sees can be in their language. The core's own fixed texts (the refusal of someone the agent doesn't know, the account-linking replies, the login errors, the tool status lines, the terminal's own lines) are English, each under a key (`core.access.unknown`, …), and an app adds a language with a file of its own: `i18n: { defaultLocale, locales: { it } }` in `mercury.config.ts`, each file mapping keys to texts. A person picks their language by asking the agent, which saves it with `set_preferred_language` (only the languages the app ships; not offered when it ships English alone) and answers in it from then on. Whoever hasn't picked one gets `defaultLocale`, then English. A key a language's file lacks shows as the key itself, and the log names the missing keys at startup. `GET /me` on the HTTP channel also says the caller's language.

  The texts that were in Italian (tool status lines, the terminal's lines) are now English by default, and the language is no longer one of the facts inferred from conversations.

  An existing app keeps working, with these changes:

  1. `access.unknownMessage` is gone. To keep a custom refusal, put it in `locales/en.json` as `{ "core.access.unknown": "…" }`, and in `mercury.config.ts` import it (`import en from "./locales/en.json";`) and set `i18n: { locales: { en } }`.
  2. To keep the status and terminal lines in Italian, add `locales/it.json` with the `core.` keys translated (start it as `{}`: the log lists the missing keys at startup), and in `mercury.config.ts` import it (`import it from "./locales/it.json";`) and set `i18n: { defaultLocale: "it", locales: { it } }` (`locales: { en, it }` when you did step 1 too).
  3. Whenever the config imports a file from `locales/` (steps 1 and 2), the image needs the folder: add `COPY --chown=mercury:mercury locales ./locales` after the `mercury.config.ts` line of the `Dockerfile`, or the app fails at startup.
  4. For the terminal (`mfw repl`) to follow the language too, add `texts: app.texts,` to `createTerminalProvider({ … })` in `src/repl.ts`; without it the terminal's own lines stay English.

- 5015642: The plugins' texts a person sees come out in their language, like the core's. Plugin contract version 5:

  - A plugin declares its texts in English in `messages`, every key under its own name (`web-search.choice.once`); the core refuses a plugin with a key outside it (and a plugin named `core` or `app`, whose keys are the core's and the app's), and the app's language files translate them. The startup log names the missing keys of the plugins too.
  - While a turn runs, a plugin gets the texts of its person as `t`: in `SessionToolContext.t`, as the second argument of a status describer (`toolStatusDescribers`, `StatusDescriber`), the third of a post-processor (`CliPostProcessor`), and in a post-turn guard, whose `statusLabel` is now `(t) => string` and whose `run` gets `t` as its third argument. `Messages`, `Params` and `Translate` are part of the contract.
  - The default status line of a CLI command is the core's `core.status.command` ("Running jira issue search"), `core.status.command-bare` without a subcommand ("Running jira"), and an unreadable command's is `core.status.command-unknown`. `createCliTool` (`@mercury-fw/cli-engine`) takes the turn's `t` among its options, handed to the post-processor: a CLI plugin passes `sctx.t`; `createCliStatusDescriber`'s describer takes it as its second argument.
  - The formatter hands a rule `t` as its second argument, and an `empty` text can be `(t) => string`; existing rules keep working as they are. An app's own texts go under `app.`, in its `locales/en.json`, which declares them (the startup log no longer lists them as unknown); `mfw create` writes the Jira rule's empty text as `app.jira.no-issues`.
  - Web search: the two choices ("Only this time", "Always for \<host\>"), the status lines and the sources heading ("Sources") are `web-search.*` texts, English by default; a list of sources the model writes under the heading in the person's language, or the English one, is still replaced by the plugin's.

  The first-party plugins released with this change are written for contract 5 and need the core released with it: an older core skips them and says why in the log. A plugin written for contract 4 isn't loaded by this core either, and the log says why: rebuild it against `PLUGIN_API_VERSION` 5 (a status describer, a guard's `statusLabel` and `run`, a post-processor take the new `t`). An app that wants the web search and status lines back in Italian adds their keys to `locales/it.json` (the log lists the missing ones at startup).

### Patch Changes

- Updated dependencies [e00ff73]
- Updated dependencies [ebde9e2]
- Updated dependencies [5015642]
  - @mercury-fw/core@0.54.0
  - @mercury-fw/utils@0.54.0

## 0.53.2

### Patch Changes

- 4a9a528: `mfw create` writes the whole persona inside `mercury.config.ts`: the assistant's name once, as a `const`, referred to by the identity and by the tone, which is written out in full, one string per line. There are no `persona/identity.md` and `persona/tone.md` files anymore, no `markdown.d.ts`, and the Dockerfile no longer copies them.

  An existing app keeps working as it is. To move it to the new layout:

  1. In `mercury.config.ts`, drop the two `import … from "./persona/…md"` lines, add `const name = "<the assistant's name>";` and set `persona: { name, identity: "…", tone: "…" }` with the text of the two files (`${name}` in a template literal where they say `{{assistant}}`, or keep `{{assistant}}`: the core still replaces it).
  2. Delete `persona/` and `markdown.d.ts`.
  3. In the `Dockerfile`, change `COPY --chown=mercury:mercury mercury.config.ts markdown.d.ts ./` to `COPY --chown=mercury:mercury mercury.config.ts ./` and delete `COPY --chown=mercury:mercury persona ./persona`.

  - @mercury-fw/core@0.53.2
  - @mercury-fw/utils@0.53.2

## 0.53.1

### Patch Changes

- @mercury-fw/core@0.53.1
- @mercury-fw/utils@0.53.1

## 0.53.0

### Minor Changes

- 79a232e: - New package `@mercury-fw/web-search-searxng`: a SearXNG instance as the web search plugin's backend, through its JSON format.
  - `mfw create --plugins web-search` adds the web search plugin with the SearXNG backend, a `searxng` service in the compose file (on the compose network only), its `searxng/settings.yml` with the JSON format on, and `SEARXNG_URL` and `SEARXNG_SECRET` in the env example.

### Patch Changes

- Updated dependencies [56e4ed5]
- Updated dependencies [c83b129]
  - @mercury-fw/core@0.53.0
  - @mercury-fw/utils@0.53.0

## 0.52.0

### Minor Changes

- 7939ff2: - `@mercury-fw/core` exports `OPERATOR_PRINCIPAL`, the terminal's principal, for a caller that drives `handleTurn` itself as the operator.
  - `@mercury-fw/cli/e2e` exports `turnFromDump` and `createExpect`, so a tool running Mercury turns of its own reads and checks them the way `mfw e2e` does.

### Patch Changes

- Updated dependencies [678c1cc]
- Updated dependencies [7939ff2]
  - @mercury-fw/core@0.52.0
  - @mercury-fw/utils@0.52.0

## 0.51.0

### Patch Changes

- Updated dependencies [b2f8cfb]
  - @mercury-fw/core@0.51.0
  - @mercury-fw/utils@0.51.0

## 0.50.4

### Patch Changes

- Updated dependencies [ef59194]
  - @mercury-fw/core@0.50.4
  - @mercury-fw/utils@0.50.4

## 0.50.3

### Patch Changes

- 1b786af: - A turn on a streaming channel (the HTTP surface) whose model sends nothing for `TURN_STALL_TIMEOUT_MS` (default two minutes, `0` turns it off) is stopped with the error "the model sent nothing for N seconds", logged as stalled. It used to hang, holding its conversation, until the service restarted. A tool that takes long doesn't count: the wait pauses while a tool runs.
  - `mfw create` lists `TURN_STALL_TIMEOUT_MS` in a new app's env example.
- Updated dependencies [1b786af]
  - @mercury-fw/core@0.50.3
  - @mercury-fw/utils@0.50.3

## 0.50.2

### Patch Changes

- Updated dependencies [4e44ff8]
  - @mercury-fw/core@0.50.2
  - @mercury-fw/utils@0.50.2

## 0.50.1

### Patch Changes

- Updated dependencies [d93e06a]
  - @mercury-fw/core@0.50.1
  - @mercury-fw/utils@0.50.1

## 0.50.0

### Patch Changes

- Updated dependencies [ae495c7]
  - @mercury-fw/core@0.50.0
  - @mercury-fw/utils@0.50.0

## 0.49.1

### Patch Changes

- Updated dependencies [5d3bfdf]
  - @mercury-fw/core@0.49.1
  - @mercury-fw/utils@0.49.1

## 0.49.0

### Patch Changes

- Updated dependencies [b7438a6]
  - @mercury-fw/core@0.49.0
  - @mercury-fw/utils@0.49.0

## 0.48.0

### Minor Changes

- 62bb3a3: - `persona.name` is the assistant's name, Mercury when left out. A name that's blank, longer than 40 characters or on more than one line stops the app at startup.
  - Every text the model reads refers to the name as `{{assistant}}`, and the core puts the persona's name there: the persona's identity and tone, the system prompt, plugin fragments, skills and tool descriptions. The model no longer takes "Mercury" for its own name when the app calls its assistant something else.
  - Where the one acting is the system around the model, the texts say "the system" or "this instance" instead of Mercury: the wiki tools, the cli-engine's errors, the jira skill and its issue lists.
  - Plugins get `assistantName` in their `build()` context, and channels in their runtime context, for texts they build while running. The login messages, the linking reply and the HTTP login page name the assistant that way.
  - The tools a person runs as the assistant itself are `<tool>AsSelf`, previously `<tool>AsMercury`. The `mercury.act-as-self` roles are unchanged.
  - `mfw create` writes the assistant's name as `persona.name`, with `persona/identity.md` and `persona/tone.md` referring to it. An existing app keeps working as it is: to rename its assistant everywhere, add `name` to its persona and write `{{assistant}}` in its persona files.

### Patch Changes

- Updated dependencies [62bb3a3]
  - @mercury-fw/core@0.48.0
  - @mercury-fw/utils@0.48.0

## 0.47.1

### Patch Changes

- e005ca4: - `mfw e2e`: a REPL that exits before its stderr has been read no longer reports "exited with code N:" without the reason.
  - @mercury-fw/core@0.47.1
  - @mercury-fw/utils@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [3d73e59]
  - @mercury-fw/core@0.47.0
  - @mercury-fw/utils@0.47.0

## 0.46.1

### Patch Changes

- Updated dependencies [a0dc010]
  - @mercury-fw/core@0.46.1
  - @mercury-fw/utils@0.46.1

## 0.46.0

### Patch Changes

- @mercury-fw/core@0.46.0
- @mercury-fw/utils@0.46.0

## 0.45.0

### Minor Changes

- 812c9c5: - A conversation reopened on the HTTP surface after Mercury freed its history comes back to the model: the summaries of its older part plus its newest messages from the archive, within a budget.
  - What a resumed conversation brings back isn't captured to long-term memory again, only the new messages are.
  - `SESSION_RESUME_MAX_CHARS` sets how much comes back (default 30000, `0` turns it off); `HTTP_SURFACE_RESUME_MAX_CHARS` sets it for the HTTP surface only.
  - `InboundTurn.resume` lets a channel mark a conversation its client reopens.
  - The episodic collection gets a `sessionKey` index.
  - `mfw create` lists `HTTP_SURFACE_RESUME_MAX_CHARS` for the HTTP channel.
  - Core's README explains how Mercury remembers a conversation.

### Patch Changes

- Updated dependencies [812c9c5]
  - @mercury-fw/core@0.45.0
  - @mercury-fw/utils@0.45.0

## 0.44.1

### Patch Changes

- c24de78: A Google Chat sender is recognised as their ZITADEL user.

  - `channel-google-chat` passes the sender's email on as a claim (`claims.email`), on messages and on card clicks, when Google vouches for it: a person's (`HUMAN`) only.
  - `zitadelDirectory` resolves a Google Chat sender to the one active ZITADEL user with that email, verified, whose links to the Google identity provider (`ZITADEL_GOOGLE_IDP_ID`, new and optional) include the sender's own Google account. Without that variable nobody is recognised from Chat. Anyone else on Chat stays unknown and can link their account with a code.
  - `mfw create` lists `ZITADEL_GOOGLE_IDP_ID` in the env example of an app with the ZITADEL directory.
  - @mercury-fw/core@0.44.1
  - @mercury-fw/utils@0.44.1

## 0.44.0

### Minor Changes

- 2c63bbf: One person across accounts: linking them by a code.

  - `POST /link` on the HTTP surface hands the caller a one-time code (`xxxx-xxxx-xxxx`, ten minutes, single use). They send it from the other account, on any channel, twice. The first time Mercury says whom the account would be linked to, the second time it links it.
  - From then on the account is the person it's linked to: one private area, one memory, the same roles. Its earlier area stays where it was, and undoing the link gives it back.
  - A link never touches the terminal, never chains, and is refused for an account the directory already knows as someone else.
  - The links live on the vault's volume, out of the vault's git and out of reach of the model and the HTTP reads.
  - `mfw identity links | link | unlink` lets the operator manage them, for instances where nobody can be shown a code.
  - Channels get the code through the confirmation hook they already call (`ctx.confirm`), and the HTTP surface gets `ctx.linking`.
  - Fixed: `ctx.confirm` refused someone the core doesn't admit before checking that their text was a token at all. On Google Chat, every message from an unknown sender came back as the refusal.

### Patch Changes

- Updated dependencies [2c63bbf]
  - @mercury-fw/core@0.44.0
  - @mercury-fw/utils@0.44.0

## 0.43.0

### Minor Changes

- 07eb858: ZITADEL as the user directory.

  - `@mercury-fw/plugin-zitadel` exports `zitadelDirectory`. Someone calling with a ZITADEL token is the ZITADEL user the token names, with the role keys of their active role assignments on the project `ZITADEL_PROJECT_ID`. A user ZITADEL doesn't find, or one that isn't active, is unknown. It reads through the zitadel CLI's service user, from code.
  - `mfw create --directory <id>` (`static` or `zitadel`) gives the new app a user directory, and the wizard asks for one.

### Patch Changes

- @mercury-fw/core@0.43.0
- @mercury-fw/utils@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [a7f2f13]
  - @mercury-fw/core@0.42.0
  - @mercury-fw/utils@0.42.0

## 0.41.0

### Minor Changes

- 2755f61: New plugin: ZITADEL through the `zitadel` CLI.

  - New package `@mercury-fw/plugin-zitadel`. It reads users (by email, username or id), their project roles and identity provider links, organizations and projects, as the person Mercury is talking to, who logs in to ZITADEL through Mercury. Nothing it runs changes ZITADEL.
  - The CLI is pinned at 2.6.0. `mfw credentials setup @mercury-fw/plugin-zitadel` sets up the service user the terminal runs as; with `--user-app` it sets up the Native app people log in through.
  - `mfw create` offers it as `zitadel`.

### Patch Changes

- @mercury-fw/core@0.41.0
- @mercury-fw/utils@0.41.0

## 0.40.0

### Minor Changes

- 0739f77: A plugin acts as the person Mercury is talking to, who logs in to the service through Mercury.

  - Plugin contract version 4: a plugin declares `actsAs: "person" | "mercury"`, and one acting as the person contributes a `login`; its tools get the turn's `person` and `requireLogin` in their context.
  - A person is offered only the plugins acting as the person: their prompt fragments, skills and tools. A plugin acting as Mercury, or declaring nothing, is offered on the terminal only until people can be allowed to make Mercury act as itself; the startup log names it.
  - `createCliTool` adds `--user` with the person's id to every command, staged confirmations included, and when the CLI exits with code 3 (not logged in) returns their login instead. `createCliPersonLogin` builds a plugin's `login` on a CLI's two-step remote login. A failed `runCli` carries `exitCode`.
  - Channel contract version 4: channels get `logins` (`accept` a callback URL, `complete` a login) and `detectLoginRequired`.
  - The HTTP channel, with `HTTP_SURFACE_PUBLIC_URL` set, streams a `login` event with the link to open and takes the person back at `GET /login/callback`, public and protected by the single-use state.
  - `mercury.cliCredentials` can declare `userSetup`, run by `mfw credentials setup <plugin> --user-app`: the app people log in through, set up without logging anyone in.
  - plugin-jira and plugin-bitbucket act as the person, on CLIs 2.3.0: set up their people's app with `--user-app` and register `<HTTP_SURFACE_PUBLIC_URL>/login/callback` on it. Jira's skill now says `currentUser()` is the person.
  - plugin-atlassian-admin acts as Mercury, on CLI 0.2.0, whose `init` asks for the key without echoing it: until permissions exist it's available on the terminal only.
  - A third-party plugin needs `apiVersion: 4` to load, and `actsAs: "person"` with a `login` to be offered to people.

### Patch Changes

- Updated dependencies [0739f77]
  - @mercury-fw/core@0.40.0
  - @mercury-fw/utils@0.40.0

## 0.39.0

### Minor Changes

- 881835c: A CLI's login is set up inside the app's container, no longer carried in the env file.

  - A plugin declares in `mercury.cliCredentials` the commands that set its CLI's login up (`setup`, required), check it (`check`) and log an identity out (`logout`), each a binary followed by its arguments.
  - `mfw credentials setup <plugin>` runs the declared setup in a one-off container on your terminal, so the CLI writes its login straight onto the credentials volume; `mfw credentials check <plugin>` runs the declared check.
  - `mfw credentials reset <plugin> [--user <key>]` runs the declared logout, of the identity Mercury runs as or of one person, instead of deleting the CLI's folder.
  - `mfw credentials set` is removed, and the core no longer unpacks `*_CONFIG_TAR_B64` variables at startup: it reports a declared login that isn't set up yet, and still links a login kept outside `~/.config` to the volume.
  - A command the model writes with `--user` is refused: which person a CLI acts as is never the model's to pick.
  - `cliUserId` (`@mercury-fw/utils`) maps a user key to the id a CLI knows a person by.
  - plugin-jira and plugin-bitbucket pin their CLIs at 2.1.0, which keep the service identity and each person apart and refuse the old login folder. After updating, remove the plugin's `*_CONFIG_TAR_B64` line from the env file and run `mfw credentials setup` once; on Jira, Mercury now runs as an Atlassian Service Account.
  - plugin-atlassian-admin keeps its CLI at 0.1.2, whose `init` doesn't prompt for the organization key: until it does, write the key from `mfw shell` with `atlassian-admin init --api-key <KEY> --org-id <ORG_ID>` (the plugin's README says so).

### Patch Changes

- Updated dependencies [881835c]
  - @mercury-fw/core@0.39.0
  - @mercury-fw/utils@0.39.0

## 0.38.1

### Patch Changes

- 972a17f: - `mfw local-packages` and `mfw create --local-packages` name each tarball in `.packs/` after its content, so a package repacked at the same version is installed anew instead of kept from Bun's cache or refused by the lockfile's integrity check
  - @mercury-fw/core@0.38.1
  - @mercury-fw/utils@0.38.1

## 0.38.0

### Minor Changes

- de1ee52: Several people talking at once.

  - `@mercury-fw/core`: turns of one conversation run one after the other, on every channel. Before, two HTTP `/turn` on the same conversation id ran together and mixed up its history.
  - `@mercury-fw/core`: a turn waiting behind another one on the same conversation is dropped as soon as its client goes away.
  - `@mercury-fw/core`: the idle capture waits for a running turn before it closes a conversation, and a sweep never starts while the previous one is still running.
  - `@mercury-fw/core`: the capture a history compression triggers no longer leaves the capture marker wrong, which could make a later capture take the same messages twice or skip new ones.
  - `@mercury-fw/core`: the tool log is kept per person, so a busy person no longer pushes everyone else's calls out of it.
  - `@mercury-fw/core`: consolidation, `index.md` updates and confirmed promotions compare against the current file in the same queue as the write, so a concurrent update is never lost.
  - `@mercury-fw/core`: vault files are written through a temporary file and a rename, so a reader never sees one half written.
  - `@mercury-fw/core`: a vault file that exists but can't be read fails a write that depends on it, instead of counting as missing.
  - `@mercury-fw/core`: the nightly review rewrites or deletes only the version of a document it read, and rereads it when it changed meanwhile.
  - `@mercury-fw/core`: each pass of the nightly review gets up to 100 steps, up from 15.
  - `@mercury-fw/cli`: an e2e case on HTTP can send its turns in `lanes` that run at the same time, each as its own user, on a conversation of its own or one they share.

### Patch Changes

- Updated dependencies [de1ee52]
  - @mercury-fw/core@0.38.0
  - @mercury-fw/utils@0.38.0

## 0.37.0

### Minor Changes

- fbaa7aa: The admin panel is gone.

  - Breaking, `@mercury-fw/core`: `composeMercury` no longer returns `startAdmin`, and `ADMIN_PANEL_ENABLED`/`ADMIN_PANEL_PORT` do nothing. An existing app removes the two lines of its `src/index.ts` that start and stop it (`const adminServer = app.startAdmin();` and `adminServer?.stop();`).
  - New apps don't start it.
  - What it showed is in the HTTP surface's read routes, scoped to the caller, and in `mfw vault` / `mfw memory` for the operator.

### Patch Changes

- Updated dependencies [fbaa7aa]
  - @mercury-fw/core@0.37.0
  - @mercury-fw/utils@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies [521db42]
  - @mercury-fw/core@0.36.0
  - @mercury-fw/utils@0.36.0

## 0.35.0

### Minor Changes

- 8d3e5af: Authentication for the HTTP surface.

  - An app declares an auth provider as `auth` in `mercury.config.ts`. The core builds it and hands channels `ctx.authenticate`. A provider that fails to load leaves the channel without it, so the surface stays closed.
  - New contract in `@mercury-fw/channel-types`: `AuthPlugin`, `AUTH_API_VERSION` and `Authenticate`. `PrincipalProvider` gains `oidc` and `static`.
  - New package `@mercury-fw/auth-oidc` verifies an OpenID Connect bearer token against the issuer's keys and checks `iss`, `aud` and expiry. It reads `OIDC_ISSUER` and `OIDC_AUDIENCE`.
  - New package `@mercury-fw/auth-static` maps fixed test tokens from `AUTH_STATIC_TOKENS` to users, for test apps and e2e tests.
  - Breaking, `@mercury-fw/channel-http`: the channel doesn't start without an auth provider.
  - `@mercury-fw/channel-http`: every route except `GET /openapi.yaml` and the `OPTIONS` preflights needs `Authorization: Bearer <token>`, and a missing or refused token gets `401` before anything runs.
  - Breaking, `@mercury-fw/channel-http`: a conversation belongs to whoever opened it. The session key is `<caller id>:<conversationId>`, so the same id from someone else is a conversation of their own. Existing HTTP conversations stay readable but can't be continued.
  - `@mercury-fw/channel-http`: a confirmation token is checked against the caller's own session, so it can't be confirmed from someone else's.
  - `@mercury-fw/channel-http`: authenticated callers get their own episodic memory and wiki area.
  - `@mercury-fw/channel-http`: the read routes (`/conversations`, `/conversation`, `/wiki/*`, `/memory/scroll`, `/tool-log`, `/confirmations`) need an authenticated caller, but still show every person's data. Scoping them per person comes next, so don't give the surface to people who shouldn't see each other's conversations yet. Confirmation tokens are never listed.
  - The HTTP `tool` event carries the name of the tool the model called. `TurnSink.onToolStart` gets it as an optional fourth argument.
  - `mfw create` pairs the HTTP channel with an auth provider: `--auth oidc|static`, which the wizard asks for once HTTP is chosen.
  - `mfw e2e` runs cases on the HTTP surface (`channel: "http"`) as one of the test's `users`, each a token the app accepts. A turn can name its own user, and it reports the response's status.
  - `mfw create --local-packages <folder>` makes an app on packed tarballs, as `mfw local-packages` does on an existing one. Versions come from the tarballs, so a package that isn't published yet works too.

### Patch Changes

- Updated dependencies [8d3e5af]
  - @mercury-fw/core@0.35.0
  - @mercury-fw/utils@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [8bed46b]
  - @mercury-fw/core@0.34.0
  - @mercury-fw/utils@0.34.0

## 0.33.0

### Minor Changes

- a493d9b: - A plugin whose CLI keeps its login in a folder declares it in its `package.json` (`mercury.cliCredentials`): `{ folder }` under `~/.config`, the default, or `{ path }` anywhere else under the home. Any plugin's CLI gets the login mechanism, not only the first-party ones.
  - The core unpacks each declared login from its env variable onto the credentials volume (`~/.config`) at startup, only when the folder isn't there yet, for the service and the REPL alike; a folder declared elsewhere in the home lives on the volume under `~/.config/mercury-home`, linked from its usual place. It warns about a declared folder with neither the folder nor the variable.
  - `mfw credentials set|reset <plugin>` names the plugin by its package or its CLI's folder (`@mercury-fw/plugin-jira` or `jira-cli`), read from the app's installed plugins; the short name (`jira`) is no longer accepted, and reset asks for the folder's name.
  - `mfw create` no longer writes `docker-entrypoint.sh` or the credentials variables in the env example, and always mounts the `cli-credentials` volume; an existing app's entrypoint keeps working alongside.
  - The generated README explains how a plugin's CLI gets its login without listing plugins.
  - jira, bitbucket and atlassian-admin declare their CLI's login folder; their READMEs point to `mfw credentials set`.

### Patch Changes

- Updated dependencies [a493d9b]
  - @mercury-fw/utils@0.33.0
  - @mercury-fw/core@0.33.0

## 0.32.0

### Minor Changes

- 1fa3a97: - Every tool plugin declared in `mercury.config.ts` loads: `MERCURY_CLIS` is no longer read. An app that used it to keep a declared plugin off now gets that plugin on; remove the plugin from the config instead.
  - A new app's env example has no `MERCURY_CLIS`, and its config's comment says every declared plugin and channel is active.
  - A plugin caught in a dependency cycle is always reported at startup.
  - The plugins' READMEs no longer ask to list them in `MERCURY_CLIS`.

### Patch Changes

- Updated dependencies [1fa3a97]
  - @mercury-fw/core@0.32.0

## 0.31.1

### Patch Changes

- Updated dependencies [7926aa2]
  - @mercury-fw/core@0.31.1

## 0.31.0

### Minor Changes

- 6ae8133: - `mfw local-packages <folder>` makes an app install `@mercury-fw/*` packages from local tarballs (`bun pm pack`) instead of the registry, transitive dependencies included; `--off` goes back to the registry.
  - `mfw e2e` runs end-to-end tests against an app's real model through its REPL: cases of turns with checks on the tool calls and the answer, repeated runs, results kept in `e2e/results/`.
  - Test files declare their cases with `e2e()` from `@mercury-fw/cli/e2e`.
  - A new app's Dockerfile copies `.packs/` when present, and its `.gitignore` leaves out `.packs/` and `e2e/results/`.
  - In the REPL, `/dump` after a confirmation no longer writes the turn before it.

### Patch Changes

- Updated dependencies [6ae8133]
  - @mercury-fw/core@0.31.0

## 0.30.0

### Minor Changes

- 238d4dc: - `mfw create` runs `bun install` in the new app, showing its output as it goes (`--no-install` to skip it).
  - `mfw create` creates a git repository on `main` with a first commit, lockfile included (`--no-git` to skip it); inside another repository it is skipped, and when git refuses a step or is missing, the message reports why and lists the commands to finish by hand.
  - `mfw create` adds `origin` when given one, in the wizard or with `--git-remote`; nothing is pushed.
  - The message at the end of `mfw create` lists what each step did and only the steps left to run.

### Patch Changes

- @mercury-fw/core@0.30.0

## 0.29.4

### Patch Changes

- Updated dependencies [63f3da2]
  - @mercury-fw/core@0.29.4

## 0.29.3

### Patch Changes

- bd643ab: - A scaffolded app with Jira marks `JIRA_SITE_URL` as required in its env example.
  - @mercury-fw/core@0.29.3

## 0.29.2

### Patch Changes

- cc31536: - `mfw create` ends by saying that, without a global `mfw`, the app's commands run as `bunx mfw <command>`, and lists the global install as an optional step.
  - @mercury-fw/core@0.29.2

## 0.29.1

### Patch Changes

- Updated dependencies [60916cb]
  - @mercury-fw/core@0.29.1

## 0.29.0

### Minor Changes

- e498dad: `mfw` is meant to be installed globally (`bun add -g @mercury-fw/cli`) and used as a plain command. Inside an app, a global `mfw` at another version hands the command over to the app's own CLI, so the app's commands always match its framework. `mfw upgrade` installs the registry's latest globally, and `mfw create` run by a stale `mfw` says to. The CLI's messages, the generated app and the docs say `mfw` instead of `bunx mfw`.

### Patch Changes

- @mercury-fw/core@0.29.0

## 0.28.4

### Patch Changes

- 65e78fe: `mfw create` (and `bun create mercury-agent`) checks the registry for a newer `@mercury-fw/cli` first, and when it's behind, as a copy left in Bun's bunx cache can be, it runs the same command through the newer version instead of writing an outdated app.
  - @mercury-fw/core@0.28.4

## 0.28.3

### Patch Changes

- 5175e10: An app created with the HTTP channel publishes the surface's port on the host (`HTTP_SURFACE_PORT`, 4100 when unset), so it's reachable from outside the container; its README says where it listens and that it has no authentication.
  - @mercury-fw/core@0.28.3

## 0.28.2

### Patch Changes

- 0c5bb5b: Dependencies at their latest minor: `ai` 7.0.126, `ai-sdk-ollama` 4.4.0, `zod` 4.6.5, `yaml` 2.9.1, `shell-quote` 1.11.0. A new app from `mfw create` runs Qdrant on its `v1` tag, which follows every 1.x release, instead of a fixed 1.19.0, and gets `@types/bun` `^1.4.2`.
- Updated dependencies [0c5bb5b]
  - @mercury-fw/core@0.28.2

## 0.28.1

### Patch Changes

- ab52977: An app created with the Google Chat channel trusts `protobufjs` in `trustedDependencies`, so its install no longer reports that package's postinstall as blocked. The channel's README says to do the same when adding it by hand.
  - @mercury-fw/core@0.28.1

## 0.28.0

### Minor Changes

- 51bd439: `mfw google-chat set-key <key-file> [--subscription <name>]` writes the Google Chat channel's service account key (and its subscription) into the app's env file, the key on one line the way the channel reads it and never printed. The channel's setup uses it in place of the hand-written `sed`/`printf` step.

### Patch Changes

- @mercury-fw/core@0.28.0

## 0.27.1

### Patch Changes

- Updated dependencies [2c0e020]
  - @mercury-fw/core@0.27.1

## 0.27.0

### Minor Changes

- d2a6be5: - A scaffolded app with tool plugins gets a `docker-entrypoint.sh`: at the first start without a CLI's config folder on the credentials volume, it unpacks that CLI's variable from the env file there, then starts the service. What the CLI refreshes afterwards stays on the volume.
  - The scaffolded env example lists each tool plugin's credentials variable, and the README explains the flow.
  - `mfw credentials set <plugin>` packs a CLI's config folder (`~/.config/<cli>`, or `--from <dir>`) into its variable in the app's env file, never printing it; `--print` prints the line to paste elsewhere.
  - `mfw credentials reset <plugin>` clears a CLI's folder from the credentials volume after you type the plugin's name, so a corrected variable is unpacked at the next start.

### Patch Changes

- @mercury-fw/core@0.27.0

## 0.26.0

### Minor Changes

- 8b92abb: - `mfw` operates an app from inside its folder: `start`, `stop` and `restart` (with `--no-cache`), `logs`, `repl`, `shell`, all as `docker compose` calls.
  - `mfw vault` maintains the wiki vault (`list`, `read`, `grep`, `write-curated`, `write-raw`) in a one-off container.
  - `mfw memory list` and `mfw memory read <collection>` read the memory on Qdrant, newest first where the collection has a timestamp index.
  - `mfw reset memory` and `mfw reset wiki` delete a memory volume after you type the app's name, then bring the service back up empty; after a memory reset a running app is restarted, so it sets up its collections again.
  - The command line is declared with commander: `--help` at every level, a suggestion for a mistyped command, and every argument checked before anything runs.
  - A scaffolded app lists `@mercury-fw/cli` among its devDependencies, at the framework's version, and its README runs it through `bunx mfw`.
  - A scaffolded app's `@types/bun` and `typescript` use caret ranges instead of exact versions.
  - The core ships a read-only memory CLI (`src/memory/memory-cli.ts`) next to the vault one, which is what `mfw memory` runs.
  - The vault CLI says so when asked to read a note that doesn't exist, instead of printing a stack trace.

### Patch Changes

- Updated dependencies [8b92abb]
  - @mercury-fw/core@0.26.0

## 0.25.1

### Patch Changes

- 5613e5e: - Mercury starts even when Qdrant isn't answering yet: the memory collections are set up in the background and retried until Qdrant is reachable, instead of crashing the process at startup.
  - A new session's context primer goes on without the last-session recap when Qdrant doesn't answer, instead of failing the turn.
  - The scaffolded app's `docker-compose.yml` restarts the app service unless it was stopped.
- Updated dependencies [5613e5e]
  - @mercury-fw/core@0.25.1

## 0.25.0

### Patch Changes

- Updated dependencies [c114e34]
  - @mercury-fw/core@0.25.0
