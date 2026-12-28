# @mercury-fw/plugin-types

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

## 0.85.0

## 0.84.0

## 0.83.0

## 0.82.4

## 0.82.3

## 0.82.2

## 0.82.1

## 0.82.0

## 0.81.0

## 0.80.0

## 0.79.2

## 0.79.1

## 0.79.0

### Minor Changes

- 7faedea: - new `@mercury-fw/context-files`: `contextFiles()`, a profile's `conversation` keeping long tool outputs, older messages (`overflow: "files"`) and, with `layers: true`, the session layers in files of its data folder, read with `read_context_file` and `search_context_files`; a conversation's files kept until unused for `cleanup.afterDays` (7)
  - `@mercury-fw/conversation-window` exports `createWindow`, `messageChars`, `createSummarizer`, `readTail`, `resumeConversation`, `resumeBudget`, `createRecallToolCalls`, `RECALL_PROMPT_FRAGMENT`
  - `Conversation.pastCall(call, shown)`: gets what the core would show of the call

## 0.78.0

### Minor Changes

- c3853f8: - `Conversation.toolOutput`: the conversation's own version of each tool result inside a turn, a confirmed action's result included; what's recorded keeps the result itself
  - `Conversation.pastCall`: what the model reads of a past call's result
  - `Conversation.turnIndex`: text in front of the person's message at every turn, after the turn layers
  - `Conversation.placeLayers`: the conversation places the session layers' blocks before the budget; new `LayerBlocks` type
  - `tool.view` trace event when the conversation's version of a tool result fails and the model reads the result itself
  - `maxSteps` on a context profile: how many steps a turn takes at most, `false` for no limit; 100 when left out

## 0.77.0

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
- bf7b7f3: - **Breaking:** plugin contract 7 (`PLUGIN_API_VERSION`): a plugin written for contract 6 isn't loaded, and the log says why: rebuild it against 7
  - `Plugin.needs` (`PluginNeed`: `"vectorIndex"`, `"conversationStore"`, `"embedding"`): the plugin's `build()` context gets `vectorIndex`, `conversations`, `embed`; a need the config doesn't declare stops the start, one declared that didn't start leaves the plugin out
  - `build()` may return a promise, awaited at startup; one that rejects leaves the plugin out
  - every plugin's `build()` context gets `backgroundModel`, `daily(name, { at, timeZone? }, fn)`, `profiles` and `toolLog`
  - `daily`: work every day at `"HH:MM"` in `timeZone` or `i18n.timeZone`, run by the service only, a missed day never made up; an `at` or a time zone that can't be stops the start
  - `PluginRuntimeContributions.conversation` (`ConversationOwner`, `Conversation`, `ConversationOpen`, `ConversationMessage`): a plugin keeping a session's conversation
  - `context.profiles.<p>.conversation`: the plugin keeping that profile's conversations. One not in `plugins` or keeping none, and a plugin keeping conversations that no profile names, stop the start
  - `ContextRequest.reopened`: whether the conversation is one its client reopened
  - `VectorIndex`, `ConversationStore`, `StoredMessage`, `StoredTitle`, `CallRecord`, `CallResult`, `TraceEntry`, `ArchivedConfirmation`, `ToolOutcome` are in the plugin contract; `@mercury-fw/channel-types` re-exports them
  - **Breaking:** `StoredMessage` lists its fields (`role`, `content`, `displays`, `calls`, `interrupted`, `trace`, `pendingNote`, `confirmation`, `turnId`): a store or a writer adding other fields no longer typechecks
  - `formatterPlugin` awaits the plugin's `build()`: its own `build()` returns a promise
  - **Migration:** a test calling a plugin's `build()` awaits it: `await plugin.build!(ctx)`

## 0.74.0

### Minor Changes

- 9c78729: - context layers declare knobs (`context.knobs`, `KnobSpec`: `boolean`, `integer`, `number`, `string`, `enum`); `req.knobs` holds each one's value in the person's profile, or its default
  - a plugin whose knob spec contradicts itself isn't loaded
  - a profile's `maxChars`, layer order and knobs can change while the instance runs, for people holding `mercury.context-admin`; kept in `context-settings.json` in the data folder, each change recorded in `context-changes.jsonl` and as a `context.changed` event
  - channel contract: `ctx.contextAdmin` (`read`, `update`, `changes`), on an instance with a `context`
  - channel-http: `GET /context`, `PATCH /context/profiles/{name}`, `GET /context/changes`
  - directory-static: README names the `mercury.context-admin` role
- 52c8130: - `context` in `mercury.config.ts`: profiles of plugins' layers with a budget in characters, `default` required, `assign` by role
  - plugin contract: `context: { scope, build }` in `build()`'s contributions, a `"session"` layer built once per session and person and kept in the system prompt, a `"turn"` layer in front of the person's message, where the model reads it on later turns too, never in the conversation's text
  - a layer runs only for people its plugin is offered to
  - a person keeps the profile picked at their first turn in a session until it closes; a `"session"` layer that fails then stays out until it closes
  - the start stops on a layer naming a plugin not in `plugins` or one with no layer, a plugin listed twice in a profile, or a budget that isn't a whole number
  - `context.assembled` in the traces: the profile, and per layer the characters and blocks added, dropped or why it was skipped
- c7a0a56: - plugin contract: `afterTurn(turn)` in `build()`'s contributions, run once a turn ended with an answer, for the plugins offered in it
  - plugin contract: `onSessionClose(session)`, run once a quiet session is closed, with its messages, for the plugins offered in its last turn
  - `ctx.job(name, urgency, fn)`: a plugin's work nobody waits on, queued for the model like the core's own, `<plugin>:<name>` in the traces
  - `ctx.model` goes through the queue: inside `ctx.job` its calls wait for a free slot, during a turn they count as turn work
  - `plugin.hook` in the traces: each hook's plugin, time taken, and whether it worked

## 0.73.0

### Minor Changes

- a8e2fe9: - the work nobody waits on (titles, memory captures, corrections, the archive's index, the nightly review) waits for the model: it runs only in the requests the turns leave free of the model's `capacity`, one model call at a time, titles, corrections and the archive's index first
  - `ollamaModel(name, { backgroundSlots })`: how many of the model's requests that work may take at once; 1 when left out, below `capacity` when it's above 1
  - a turn's corrections, its threshold capture and its message's indexing no longer hold the conversation's next turn
  - a model of a plugin's own (`ctx.modelFor`) goes through the same queue
  - `background.job` in the traces: each piece of that work that called a model, its models, model calls, time waited, time taken, and whether it was done, failed or dropped at stop
  - `mfw create`: `backgroundSlots` read from `OLLAMA_BACKGROUND_SLOTS`, in the env example
  - **Migration:** to set it from the environment, add `backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),` to the turn model's `ollamaModel(...)` in `mercury.config.ts`
- 40fde6b: - `ollamaModel(name, settings?)` and `ollamaEmbedding(name, { capacity }?)` declare a model; `capacity`, how many requests its server answers at once, 1 when left out
  - `models` in `mercury.config.ts`: `turn` (required), `background` (titles, memory captures, corrections, nightly review; the turn's when left out), `embedding`
  - a `vectorIndex` without `models.embedding` stops the start
  - `ctx.modelFor(handle)` in a plugin's `build()`: the model of a handle the plugin was given in its configuration
  - `system.start` carries `models` (each role's name and capacity) instead of `model` and `modelSettings`
  - the startup log names each role's model
  - `mfw create`: the config declares `main` from `OLLAMA_MODEL` and its settings, and `models` with `turn` and `embedding`; `OLLAMA_CAPACITY` in the env example
  - **Breaking:** `model` is gone from `mercury.config.ts`, and the core no longer reads `OLLAMA_MODEL` or `OLLAMA_EMBEDDING_MODEL`: declare the models in `models`
  - **Migration:** in `mercury.config.ts`, import `ollamaEmbedding` and `ollamaModel` from `@mercury-fw/core`, add above the config `const main = ollamaModel(process.env.OLLAMA_MODEL, { think: envBoolean("OLLAMA_THINK", true), temperature: envNumber("OLLAMA_TEMPERATURE"), topP: envNumber("OLLAMA_TOP_P"), topK: envNumber("OLLAMA_TOP_K"), capacity: envNumber("OLLAMA_CAPACITY") });`, and replace the `model: { ... }` section with `models: { turn: main, embedding: ollamaEmbedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text") },`; `OLLAMA_CAPACITY` is optional

### Patch Changes

- 4a00b0c: - **Breaking:** new required `MERCURY_DATA_PATH`, the folder for Mercury's own state (account links, profiles, plugins' `dataDir`, traces, `trace-secret`), no longer in the vault's `.mercury/`; the start stops without it
  - first start with an empty data folder copies the vault's `.mercury/` into it, leaving the original in place; a failed copy is undone and stops the start
  - `system.migrated` trace event when that copy happens
  - `mfw identity` reads the links from `MERCURY_DATA_PATH`
  - `mfw reset wiki` no longer deletes links, profiles and traces
  - `mfw reset data` deletes the `mercury-data` volume
  - `mfw create`: new apps get a `mercury-data` volume mounted at `/app/data` and `MERCURY_DATA_PATH=/app/data`
  - **Migration:** in `Dockerfile`, add `/app/data` to the `mkdir -p` and the `chown mercury:mercury` of the volumes' mount points; in `docker-compose.yml`, add `- mercury-data:/app/data` to the `mercury` service's `volumes` and `mercury-data:` with `name: <app>_mercury-data` under the top-level `volumes`; in `.env`, add `MERCURY_DATA_PATH=/app/data`; then `mfw start`

## 0.72.0

## 0.71.0

### Minor Changes

- 2b08f7e: - `formatterPlugin` renders the `display` of every tool a plugin contributes, typed tools included (`{ ok: true, …, display }`)
  - formatter rule `{ item, empty?, always: true }`: that kind is shown after the answer without `present`, the model gets `shown: true` next to its `displayRef`
  - `ToolDisplay.always`
  - the core strips `display` from every plugin tool's result and stashes it, a typed tool's too
  - stashed list labels: the tool name, its input and the item count
  - a failed or cancelled turn's displays are no longer appended to the next answer
  - `present` is offered with any plugin tool
  - **Breaking:** `createCliTool` no longer takes `stashDisplay` and returns the post-processor's `display` as it is: drop the option
  - **Breaking:** a hand-written `DisplayHandler` returns `{ text, always? }` instead of a string: wrap the text

## 0.70.0

## 0.69.0

## 0.68.0

## 0.67.0

## 0.66.0

## 0.65.1

## 0.65.0

## 0.64.0

## 0.63.0

## 0.62.0

## 0.61.0

## 0.60.0

## 0.59.2

### Patch Changes

- f631dd5: README: a link to the package's page on Mercury's documentation site (https://lucabro81.github.io/mercury-fw/), published from this release on. The HTTP channel's README points to the HTTP API reference there, and the core's memory section to the page that explains it.

## 0.59.1

## 0.59.0

## 0.58.0

## 0.57.0

## 0.56.0

## 0.55.0

### Minor Changes

- eac72fa: Every plugin says what it lets the agent do, and the agent can tell. Plugin contract version 6:

  - A plugin declares a `description`: one sentence, in English, for the model, on what it lets the assistant do (`{{assistant}}` stands for its name). How to use it stays in its fragment and skills.
  - The core doesn't load a plugin whose description is missing, blank or more than one line, and the log says why.
  - The system prompt lists the plugins offered to the person, each with its description, right after the persona's identity, and tells the model to answer "what can you do?" from that list. A plugin the person may not use isn't listed; with no plugin offered there's no list.
  - The first-party plugins released with this change carry a description each, are written for contract 6 and need the framework at 0.55.0 or later: the peer range on `@mercury-fw/plugin-types` starts there.

  A plugin written for contract 5 isn't loaded by this core, and the log says why: add a `description` and rebuild it against `PLUGIN_API_VERSION` 6.

## 0.54.0

### Minor Changes

- 5015642: The plugins' texts a person sees come out in their language, like the core's. Plugin contract version 5:

  - A plugin declares its texts in English in `messages`, every key under its own name (`web-search.choice.once`); the core refuses a plugin with a key outside it (and a plugin named `core` or `app`, whose keys are the core's and the app's), and the app's language files translate them. The startup log names the missing keys of the plugins too.
  - While a turn runs, a plugin gets the texts of its person as `t`: in `SessionToolContext.t`, as the second argument of a status describer (`toolStatusDescribers`, `StatusDescriber`), the third of a post-processor (`CliPostProcessor`), and in a post-turn guard, whose `statusLabel` is now `(t) => string` and whose `run` gets `t` as its third argument. `Messages`, `Params` and `Translate` are part of the contract.
  - The default status line of a CLI command is the core's `core.status.command` ("Running jira issue search"), `core.status.command-bare` without a subcommand ("Running jira"), and an unreadable command's is `core.status.command-unknown`. `createCliTool` (`@mercury-fw/cli-engine`) takes the turn's `t` among its options, handed to the post-processor: a CLI plugin passes `sctx.t`; `createCliStatusDescriber`'s describer takes it as its second argument.
  - The formatter hands a rule `t` as its second argument, and an `empty` text can be `(t) => string`; existing rules keep working as they are. An app's own texts go under `app.`, in its `locales/en.json`, which declares them (the startup log no longer lists them as unknown); `mfw create` writes the Jira rule's empty text as `app.jira.no-issues`.
  - Web search: the two choices ("Only this time", "Always for \<host\>"), the status lines and the sources heading ("Sources") are `web-search.*` texts, English by default; a list of sources the model writes under the heading in the person's language, or the English one, is still replaced by the plugin's.

  The first-party plugins released with this change are written for contract 5 and need the core released with it: an older core skips them and says why in the log. A plugin written for contract 4 isn't loaded by this core either, and the log says why: rebuild it against `PLUGIN_API_VERSION` 5 (a status describer, a guard's `statusLabel` and `run`, a post-processor take the new `t`). An app that wants the web search and status lines back in Italian adds their keys to `locales/it.json` (the log lists the missing ones at startup).

## 0.53.2

## 0.53.1

## 0.53.0

### Minor Changes

- 56e4ed5: - A plugin can act as no one (`actsAs: "anyone"`): for a public service with no login, such as web search. It is offered to everyone (still within `access.plugins`), never with a variant acting as Mercury, and the operator gets it under its own names.
  - The tools of such a plugin get the turn's `person` all the same (the operator's key on the terminal), to keep what belongs to each person; they can't start a login.
  - An older core reads `"anyone"` as `"mercury"`: the plugin is offered only to whoever may make Mercury act as itself.
- c83b129: - New plugin `@mercury-fw/plugin-web-search`: `web_search` through a backend package of the app's choice, and `web_fetch` to read a page and hand the model its title and text.
  - A page is read right away only on a host the instance allows (`allowedHosts`) or the person allowed; for any other host the person chooses between reading that page only and allowing the host for good (their own list, kept in the plugin's folder), and the page goes back to the model either way.
  - Internal addresses are never read, redirects included, and only HTML and plain text are, up to 2 MB and 20,000 characters.
  - An answer built on pages ends with the list of the pages read (`Fonti:`).
  - A post-turn guard's `shouldRun` gets the turn's steps as a second argument.

## 0.52.0

### Minor Changes

- 678c1cc: - A plugin gets a folder of its own on the vault's volume, `PluginRuntimeContext.dataDir` (`<vault>/.mercury/plugins/<name>/`), created by the core before `build()`: data it keeps there survives a restart, and never reaches the model or the wiki.
  - A plugin whose name isn't a safe folder name, or whose folder can't be created, gets none (the core logs why) and loads anyway.

## 0.51.0

### Minor Changes

- b2f8cfb: - A confirmation can offer several choices (for example "only this time" / "always for this host"): a plugin tool stages them with the new `stageChoices` of `SessionToolContext`, and gets one token per choice. The person takes one; the others die with it, and they all expire together.
  - The paper-trail note of a group of choices is one, under its first token, and says which choice was taken.
  - `detectPendingConfirmation` returns the `choices` a staging offers; a plain staging is one choice labelled `Conferma`.
  - A confirmed action can hand its result back to the model (`resume` on a choice): instead of showing the person the raw result, the channel resumes the turn and the model answers on it, the result reaching it as the tool result of the call that staged it, never stored in the history.
  - A resumed turn answers the person who confirmed even in a shared space, and the line standing for the confirmation isn't archived as something they said. A result nobody resumes within five minutes (the life of a confirmation token) is forgotten, and a restart loses it.
  - `InboundTurn.resumeAfterConfirm` and `RESUME_AFTER_CONFIRM` (channel contract) carry the resumed turn; `ConfirmOutcome` has a `resume` status.
  - Terminal: every choice is printed on its own line with its token; a confirmation that resumes runs the turn again.
  - Google Chat: the confirmation card has one button per choice; a typed token or a clicked choice that resumes runs the turn again, in the session's queue. The channel now needs channel-types 0.51.0 or later.
  - HTTP: the `pending` event carries `choices`; a token sent to `POST /turn` that resumes streams the model's answer on the same request; `POST /confirm` answers `resume: true`, and `POST /turn { resume: true, conversationId }` runs that turn. The channel now needs channel-types 0.51.0 or later.

## 0.50.4

## 0.50.3

## 0.50.2

## 0.50.1

## 0.50.0

### Minor Changes

- ae495c7: - The model is told, at the end of every prompt, which lists it already showed in the conversation: each one's ref and the command that built it, never the list itself. It can show one again with `present`, or run the command again for fresh data, instead of retyping it from memory.
  - A list shown in a conversation stays available for `present` as long as the conversation, previously five minutes, at most the ten most recent per conversation.
  - `stashDisplay` takes an optional label, and the cli-engine passes the command that built the list with its number of items.
  - The jira skill points to the lists already shown, and keeps a new search for fresh data.

## 0.49.1

## 0.49.0

## 0.48.0

### Minor Changes

- 62bb3a3: - `persona.name` is the assistant's name, Mercury when left out. A name that's blank, longer than 40 characters or on more than one line stops the app at startup.
  - Every text the model reads refers to the name as `{{assistant}}`, and the core puts the persona's name there: the persona's identity and tone, the system prompt, plugin fragments, skills and tool descriptions. The model no longer takes "Mercury" for its own name when the app calls its assistant something else.
  - Where the one acting is the system around the model, the texts say "the system" or "this instance" instead of Mercury: the wiki tools, the cli-engine's errors, the jira skill and its issue lists.
  - Plugins get `assistantName` in their `build()` context, and channels in their runtime context, for texts they build while running. The login messages, the linking reply and the HTTP login page name the assistant that way.
  - The tools a person runs as the assistant itself are `<tool>AsSelf`, previously `<tool>AsMercury`. The `mercury.act-as-self` roles are unchanged.
  - `mfw create` writes the assistant's name as `persona.name`, with `persona/identity.md` and `persona/tone.md` referring to it. An existing app keeps working as it is: to rename its assistant everywhere, add `name` to its persona and write `{{assistant}}` in its persona files.

## 0.47.1

## 0.47.0

## 0.46.1

## 0.46.0

## 0.45.0

## 0.44.1

## 0.44.0

## 0.43.0

## 0.42.0

## 0.41.0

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

## 0.39.0

## 0.38.1

## 0.38.0

## 0.37.0

## 0.36.0

## 0.35.0

## 0.34.0

## 0.33.0

## 0.32.0

## 0.31.1

## 0.31.0

## 0.30.0

## 0.29.4

## 0.29.3

## 0.29.2

## 0.29.1

## 0.29.0

## 0.28.4

## 0.28.3

## 0.28.2

## 0.28.1

## 0.28.0

## 0.27.1

## 0.27.0

## 0.26.0

## 0.25.1

## 0.25.0
