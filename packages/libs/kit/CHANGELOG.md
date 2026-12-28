# @mercury-fw/kit

## 0.87.0

### Patch Changes

- Updated dependencies [d005d50]
  - @mercury-fw/plugin-types@0.87.0
  - @mercury-fw/channel-types@0.87.0

## 0.86.0

### Patch Changes

- Updated dependencies [c966789]
  - @mercury-fw/plugin-types@0.86.0
  - @mercury-fw/channel-types@0.86.0

## 0.85.0

### Patch Changes

- @mercury-fw/plugin-types@0.85.0
- @mercury-fw/channel-types@0.85.0

## 0.84.0

### Patch Changes

- @mercury-fw/plugin-types@0.84.0
- @mercury-fw/channel-types@0.84.0

## 0.83.0

### Patch Changes

- @mercury-fw/plugin-types@0.83.0
- @mercury-fw/channel-types@0.83.0

## 0.82.4

### Patch Changes

- @mercury-fw/plugin-types@0.82.4
- @mercury-fw/channel-types@0.82.4

## 0.82.3

### Patch Changes

- f5b69cf: - README: how a plugin adds it, and that its API is the contracts', also its page on the docs site (Your plugins → Libraries)
  - `package.json`: a `description`
  - @mercury-fw/plugin-types@0.82.3
  - @mercury-fw/channel-types@0.82.3

## 0.82.2

### Patch Changes

- 7ed74ff: - README: links to the docs site's Your plugins section (Writing a plugin, What a plugin can use)
  - @mercury-fw/plugin-types@0.82.2
  - @mercury-fw/channel-types@0.82.2

## 0.82.1

### Patch Changes

- @mercury-fw/plugin-types@0.82.1
- @mercury-fw/channel-types@0.82.1

## 0.82.0

### Patch Changes

- @mercury-fw/plugin-types@0.82.0
- @mercury-fw/channel-types@0.82.0

## 0.81.0

### Patch Changes

- @mercury-fw/plugin-types@0.81.0
- @mercury-fw/channel-types@0.81.0

## 0.80.0

### Patch Changes

- 4ae08df: - `mfw create`: new apps get an `AGENTS.md` and the `mercury-plugin` skill (`.claude/skills/`, `.agents/skills/`), for a coding assistant working on the app and writing its plugins
  - `mfw agent-files`: writes them into an existing app, keeping any file already there
  - kit README: a minimal plugin, sections, and the way to start one (`mfw plugin create`)
  - **Migration:** to give an existing app `AGENTS.md` and the `mercury-plugin` skill, run `mfw agent-files` in it
- Updated dependencies [adf660d]
  - @mercury-fw/channel-types@0.80.0
  - @mercury-fw/plugin-types@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/plugin-types@0.79.2
- @mercury-fw/channel-types@0.79.2

## 0.79.1

### Patch Changes

- @mercury-fw/plugin-types@0.79.1
- @mercury-fw/channel-types@0.79.1

## 0.79.0

### Patch Changes

- Updated dependencies [7faedea]
  - @mercury-fw/plugin-types@0.79.0
  - @mercury-fw/channel-types@0.79.0

## 0.78.0

### Patch Changes

- Updated dependencies [c3853f8]
  - @mercury-fw/plugin-types@0.78.0
  - @mercury-fw/channel-types@0.78.0

## 0.77.0

### Patch Changes

- @mercury-fw/plugin-types@0.77.0
- @mercury-fw/channel-types@0.77.0

## 0.76.0

### Patch Changes

- Updated dependencies [6534831]
  - @mercury-fw/channel-types@0.76.0
  - @mercury-fw/plugin-types@0.76.0

## 0.75.0

### Minor Changes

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

### Patch Changes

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
- Updated dependencies [21716af]
- Updated dependencies [4d0c1ed]
- Updated dependencies [bf7b7f3]
- Updated dependencies [2df58af]
  - @mercury-fw/plugin-types@0.75.0
  - @mercury-fw/channel-types@0.75.0

## 0.74.0

### Minor Changes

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

### Patch Changes

- 9c78729: - context layers declare knobs (`context.knobs`, `KnobSpec`: `boolean`, `integer`, `number`, `string`, `enum`); `req.knobs` holds each one's value in the person's profile, or its default
  - a plugin whose knob spec contradicts itself isn't loaded
  - a profile's `maxChars`, layer order and knobs can change while the instance runs, for people holding `mercury.context-admin`; kept in `context-settings.json` in the data folder, each change recorded in `context-changes.jsonl` and as a `context.changed` event
  - channel contract: `ctx.contextAdmin` (`read`, `update`, `changes`), on an instance with a `context`
  - channel-http: `GET /context`, `PATCH /context/profiles/{name}`, `GET /context/changes`
  - directory-static: README names the `mercury.context-admin` role
- Updated dependencies [9c78729]
- Updated dependencies [52c8130]
- Updated dependencies [c7a0a56]
  - @mercury-fw/plugin-types@0.74.0
  - @mercury-fw/channel-types@0.74.0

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
- Updated dependencies [a8e2fe9]
- Updated dependencies [fb1f30a]
- Updated dependencies [4a00b0c]
- Updated dependencies [40fde6b]
- Updated dependencies [b634bd1]
  - @mercury-fw/plugin-types@0.73.0
  - @mercury-fw/channel-types@0.73.0

## 0.72.0

### Patch Changes

- Updated dependencies [468cb12]
  - @mercury-fw/channel-types@0.72.0
  - @mercury-fw/plugin-types@0.72.0

## 0.71.0

### Patch Changes

- Updated dependencies [2b08f7e]
  - @mercury-fw/plugin-types@0.71.0
  - @mercury-fw/channel-types@0.71.0

## 0.70.0

### Patch Changes

- Updated dependencies [07d1ef6]
  - @mercury-fw/channel-types@0.70.0
  - @mercury-fw/plugin-types@0.70.0

## 0.69.0

### Patch Changes

- @mercury-fw/plugin-types@0.69.0
- @mercury-fw/channel-types@0.69.0

## 0.68.0

### Patch Changes

- Updated dependencies [148417b]
  - @mercury-fw/channel-types@0.68.0
  - @mercury-fw/plugin-types@0.68.0

## 0.67.0

### Patch Changes

- @mercury-fw/plugin-types@0.67.0
- @mercury-fw/channel-types@0.67.0

## 0.66.0

### Patch Changes

- @mercury-fw/plugin-types@0.66.0
- @mercury-fw/channel-types@0.66.0

## 0.65.1

### Patch Changes

- @mercury-fw/plugin-types@0.65.1
- @mercury-fw/channel-types@0.65.1

## 0.65.0

### Patch Changes

- Updated dependencies [7a76257]
  - @mercury-fw/channel-types@0.65.0
  - @mercury-fw/plugin-types@0.65.0

## 0.64.0

### Patch Changes

- @mercury-fw/plugin-types@0.64.0
- @mercury-fw/channel-types@0.64.0

## 0.63.0

### Patch Changes

- @mercury-fw/plugin-types@0.63.0
- @mercury-fw/channel-types@0.63.0

## 0.62.0

### Patch Changes

- @mercury-fw/plugin-types@0.62.0
- @mercury-fw/channel-types@0.62.0

## 0.61.0

### Patch Changes

- Updated dependencies [1e7fdeb]
  - @mercury-fw/channel-types@0.61.0
  - @mercury-fw/plugin-types@0.61.0

## 0.60.0

### Patch Changes

- @mercury-fw/plugin-types@0.60.0
- @mercury-fw/channel-types@0.60.0

## 0.59.2

### Patch Changes

- f631dd5: README: a link to the package's page on Mercury's documentation site (https://lucabro81.github.io/mercury-fw/), published from this release on. The HTTP channel's README points to the HTTP API reference there, and the core's memory section to the page that explains it.
- Updated dependencies [f631dd5]
  - @mercury-fw/channel-types@0.59.2
  - @mercury-fw/plugin-types@0.59.2

## 0.59.1

### Patch Changes

- @mercury-fw/plugin-types@0.59.1
- @mercury-fw/channel-types@0.59.1

## 0.59.0

### Patch Changes

- Updated dependencies [7c9a038]
  - @mercury-fw/channel-types@0.59.0
  - @mercury-fw/plugin-types@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [e3eb49d]
  - @mercury-fw/channel-types@0.58.0
  - @mercury-fw/plugin-types@0.58.0

## 0.57.0

### Patch Changes

- @mercury-fw/plugin-types@0.57.0
- @mercury-fw/channel-types@0.57.0

## 0.56.0

### Patch Changes

- Updated dependencies [1126106]
  - @mercury-fw/channel-types@0.56.0
  - @mercury-fw/plugin-types@0.56.0

## 0.55.0

### Minor Changes

- eac72fa: Every plugin says what it lets the agent do, and the agent can tell. Plugin contract version 6:

  - A plugin declares a `description`: one sentence, in English, for the model, on what it lets the assistant do (`{{assistant}}` stands for its name). How to use it stays in its fragment and skills.
  - The core doesn't load a plugin whose description is missing, blank or more than one line, and the log says why.
  - The system prompt lists the plugins offered to the person, each with its description, right after the persona's identity, and tells the model to answer "what can you do?" from that list. A plugin the person may not use isn't listed; with no plugin offered there's no list.
  - The first-party plugins released with this change carry a description each, are written for contract 6 and need the framework at 0.55.0 or later: the peer range on `@mercury-fw/plugin-types` starts there.

  A plugin written for contract 5 isn't loaded by this core, and the log says why: add a `description` and rebuild it against `PLUGIN_API_VERSION` 6.

### Patch Changes

- Updated dependencies [eac72fa]
  - @mercury-fw/plugin-types@0.55.0
  - @mercury-fw/channel-types@0.55.0

## 0.54.0

### Patch Changes

- Updated dependencies [e00ff73]
- Updated dependencies [5015642]
  - @mercury-fw/channel-types@0.54.0
  - @mercury-fw/plugin-types@0.54.0

## 0.53.2

### Patch Changes

- @mercury-fw/plugin-types@0.53.2
- @mercury-fw/channel-types@0.53.2

## 0.53.1

### Patch Changes

- Updated dependencies [edfebb5]
  - @mercury-fw/channel-types@0.53.1
  - @mercury-fw/plugin-types@0.53.1

## 0.53.0

### Patch Changes

- Updated dependencies [56e4ed5]
- Updated dependencies [c83b129]
  - @mercury-fw/plugin-types@0.53.0
  - @mercury-fw/channel-types@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [678c1cc]
  - @mercury-fw/plugin-types@0.52.0
  - @mercury-fw/channel-types@0.52.0

## 0.51.0

### Patch Changes

- Updated dependencies [b2f8cfb]
  - @mercury-fw/plugin-types@0.51.0
  - @mercury-fw/channel-types@0.51.0

## 0.50.4

### Patch Changes

- @mercury-fw/plugin-types@0.50.4
- @mercury-fw/channel-types@0.50.4

## 0.50.3

### Patch Changes

- @mercury-fw/plugin-types@0.50.3
- @mercury-fw/channel-types@0.50.3

## 0.50.2

### Patch Changes

- @mercury-fw/plugin-types@0.50.2
- @mercury-fw/channel-types@0.50.2

## 0.50.1

### Patch Changes

- @mercury-fw/plugin-types@0.50.1
- @mercury-fw/channel-types@0.50.1

## 0.50.0

### Patch Changes

- Updated dependencies [ae495c7]
  - @mercury-fw/plugin-types@0.50.0
  - @mercury-fw/channel-types@0.50.0

## 0.49.1

### Patch Changes

- @mercury-fw/plugin-types@0.49.1
- @mercury-fw/channel-types@0.49.1

## 0.49.0

### Patch Changes

- Updated dependencies [b7438a6]
  - @mercury-fw/channel-types@0.49.0
  - @mercury-fw/plugin-types@0.49.0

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
  - @mercury-fw/plugin-types@0.48.0
  - @mercury-fw/channel-types@0.48.0

## 0.47.1

### Patch Changes

- @mercury-fw/plugin-types@0.47.1
- @mercury-fw/channel-types@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [3d73e59]
  - @mercury-fw/channel-types@0.47.0
  - @mercury-fw/plugin-types@0.47.0

## 0.46.1

### Patch Changes

- @mercury-fw/plugin-types@0.46.1
- @mercury-fw/channel-types@0.46.1

## 0.46.0

### Patch Changes

- Updated dependencies [4184ea6]
  - @mercury-fw/channel-types@0.46.0
  - @mercury-fw/plugin-types@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [812c9c5]
  - @mercury-fw/channel-types@0.45.0
  - @mercury-fw/plugin-types@0.45.0

## 0.44.1

### Patch Changes

- @mercury-fw/plugin-types@0.44.1
- @mercury-fw/channel-types@0.44.1

## 0.44.0

### Patch Changes

- Updated dependencies [2c63bbf]
  - @mercury-fw/channel-types@0.44.0
  - @mercury-fw/plugin-types@0.44.0

## 0.43.0

### Patch Changes

- @mercury-fw/plugin-types@0.43.0
- @mercury-fw/channel-types@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [a7f2f13]
  - @mercury-fw/channel-types@0.42.0
  - @mercury-fw/plugin-types@0.42.0

## 0.41.0

### Patch Changes

- @mercury-fw/plugin-types@0.41.0
- @mercury-fw/channel-types@0.41.0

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
  - @mercury-fw/plugin-types@0.40.0
  - @mercury-fw/channel-types@0.40.0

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

- @mercury-fw/plugin-types@0.39.0
- @mercury-fw/channel-types@0.39.0

## 0.38.1

### Patch Changes

- @mercury-fw/plugin-types@0.38.1
- @mercury-fw/channel-types@0.38.1

## 0.38.0

### Patch Changes

- @mercury-fw/plugin-types@0.38.0
- @mercury-fw/channel-types@0.38.0

## 0.37.0

### Patch Changes

- @mercury-fw/plugin-types@0.37.0
- @mercury-fw/channel-types@0.37.0

## 0.36.0

### Patch Changes

- Updated dependencies [521db42]
  - @mercury-fw/channel-types@0.36.0
  - @mercury-fw/plugin-types@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [8d3e5af]
  - @mercury-fw/channel-types@0.35.0
  - @mercury-fw/plugin-types@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [8bed46b]
  - @mercury-fw/channel-types@0.34.0
  - @mercury-fw/plugin-types@0.34.0

## 0.33.0

### Minor Changes

- a493d9b: - A plugin whose CLI keeps its login in a folder declares it in its `package.json` (`mercury.cliCredentials`): `{ folder }` under `~/.config`, the default, or `{ path }` anywhere else under the home. Any plugin's CLI gets the login mechanism, not only the first-party ones.
  - The core unpacks each declared login from its env variable onto the credentials volume (`~/.config`) at startup, only when the folder isn't there yet, for the service and the REPL alike; a folder declared elsewhere in the home lives on the volume under `~/.config/mercury-home`, linked from its usual place. It warns about a declared folder with neither the folder nor the variable.
  - `mfw credentials set|reset <plugin>` names the plugin by its package or its CLI's folder (`@mercury-fw/plugin-jira` or `jira-cli`), read from the app's installed plugins; the short name (`jira`) is no longer accepted, and reset asks for the folder's name.
  - `mfw create` no longer writes `docker-entrypoint.sh` or the credentials variables in the env example, and always mounts the `cli-credentials` volume; an existing app's entrypoint keeps working alongside.
  - The generated README explains how a plugin's CLI gets its login without listing plugins.
  - jira, bitbucket and atlassian-admin declare their CLI's login folder; their READMEs point to `mfw credentials set`.

### Patch Changes

- @mercury-fw/plugin-types@0.33.0
- @mercury-fw/channel-types@0.33.0

## 0.32.0

### Patch Changes

- @mercury-fw/plugin-types@0.32.0
- @mercury-fw/channel-types@0.32.0

## 0.31.1

### Patch Changes

- @mercury-fw/plugin-types@0.31.1
- @mercury-fw/channel-types@0.31.1

## 0.31.0

### Patch Changes

- @mercury-fw/plugin-types@0.31.0
- @mercury-fw/channel-types@0.31.0

## 0.30.0

### Patch Changes

- @mercury-fw/plugin-types@0.30.0
- @mercury-fw/channel-types@0.30.0

## 0.29.4

### Patch Changes

- @mercury-fw/plugin-types@0.29.4
- @mercury-fw/channel-types@0.29.4

## 0.29.3

### Patch Changes

- @mercury-fw/plugin-types@0.29.3
- @mercury-fw/channel-types@0.29.3

## 0.29.2

### Patch Changes

- @mercury-fw/plugin-types@0.29.2
- @mercury-fw/channel-types@0.29.2

## 0.29.1

### Patch Changes

- @mercury-fw/plugin-types@0.29.1
- @mercury-fw/channel-types@0.29.1

## 0.29.0

### Patch Changes

- @mercury-fw/plugin-types@0.29.0
- @mercury-fw/channel-types@0.29.0

## 0.28.4

### Patch Changes

- @mercury-fw/plugin-types@0.28.4
- @mercury-fw/channel-types@0.28.4

## 0.28.3

### Patch Changes

- @mercury-fw/plugin-types@0.28.3
- @mercury-fw/channel-types@0.28.3

## 0.28.2

### Patch Changes

- @mercury-fw/plugin-types@0.28.2
- @mercury-fw/channel-types@0.28.2

## 0.28.1

### Patch Changes

- @mercury-fw/plugin-types@0.28.1
- @mercury-fw/channel-types@0.28.1

## 0.28.0

### Patch Changes

- @mercury-fw/plugin-types@0.28.0
- @mercury-fw/channel-types@0.28.0

## 0.27.1

### Patch Changes

- @mercury-fw/plugin-types@0.27.1
- @mercury-fw/channel-types@0.27.1

## 0.27.0

### Patch Changes

- @mercury-fw/plugin-types@0.27.0
- @mercury-fw/channel-types@0.27.0

## 0.26.0

### Patch Changes

- @mercury-fw/plugin-types@0.26.0
- @mercury-fw/channel-types@0.26.0

## 0.25.1

### Patch Changes

- @mercury-fw/plugin-types@0.25.1
- @mercury-fw/channel-types@0.25.1

## 0.25.0

### Patch Changes

- @mercury-fw/plugin-types@0.25.0
- @mercury-fw/channel-types@0.25.0
