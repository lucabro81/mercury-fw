---
title: mercury.config.ts
description: Every field of an app's configuration file.
sidebar:
  order: 1
---

`mercury.config.ts`, at the root of the app, declares what the agent is made of. It exports the result of
`defineMercuryConfig`, which does nothing at runtime: it's there so your editor and `tsc` check every field.

```ts title="mercury.config.ts"
import { defineMercuryConfig, envBoolean, envNumber } from "@mercury-fw/core";
import { ollama } from "@mercury-fw/provider-ollama";
import { httpChannel } from "@mercury-fw/channel-http";
import { oidcAuth } from "@mercury-fw/auth-oidc";
import { staticDirectory } from "@mercury-fw/directory-static";
import en from "./locales/en.json";
import it from "./locales/it.json";
import pkg from "./package.json";
import { jsonlTraces } from "@mercury-fw/trace-jsonl";
import { qdrantConversations, qdrantIndex } from "@mercury-fw/store-qdrant";
import { conversationWindow } from "@mercury-fw/conversation-window";
import { wiki } from "@mercury-fw/wiki";
import { archive } from "@mercury-fw/archive";
import { titles } from "@mercury-fw/titles";
import { profile } from "@mercury-fw/profile";
import { memory } from "@mercury-fw/memory";
import { corrections } from "@mercury-fw/corrections";

const name = "Hermes";
const teamWiki = wiki({ review: { dreaming: {} } });
const longTermMemory = memory({ wiki: teamWiki });
const conversation = conversationWindow({ earlier: longTermMemory });

const server = ollama({
  name: "ollama",
  capacity: envNumber("OLLAMA_CAPACITY"),
  backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),
});

const main = server.model(process.env.OLLAMA_MODEL, {
  think: envBoolean("OLLAMA_THINK", true),
  temperature: envNumber("OLLAMA_TEMPERATURE"),
  topP: envNumber("OLLAMA_TOP_P"),
  topK: envNumber("OLLAMA_TOP_K"),
});

export default defineMercuryConfig({
  persona: {
    name,
    identity: `You are ${name}, the platform team's release assistant.`,
    tone: [
      "DO:",
      "- Answer directly, in plain text only.",
      // …
    ].join("\n"),
  },
  plugins: [conversation, teamWiki, longTermMemory, archive(), titles(), profile(), corrections({ wiki: teamWiki })],
  channels: [httpChannel],
  auth: oidcAuth,
  directory: staticDirectory,
  vectorIndex: qdrantIndex(),
  conversationStore: qdrantConversations(),
  access: { unknown: "refuse" },
  models: {
    turn: main,
    embedding: server.embedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),
  },
  context: { profiles: { default: { conversation, layers: [teamWiki, longTermMemory], budget: { maxChars: 8000 } } } },
  i18n: { defaultLocale: "it", locales: { en, it } },
  traces: { sink: jsonlTraces(), level: "meta" },
  version: pkg.version,
});
```

Settings that change between machines, and secrets, never go here: they go in `.env`, and each piece reads its own
(see [Environment variables](../environment/)). A field whose value changes between machines, like a model's settings in
[`models`](#models), reads it from `.env` through `envNumber` or `envBoolean`.

## `plugins`

**Required.** The tool plugins, each active as soon as it's listed. An empty list is fine: the agent talks, with no
tools. A plugin that can't load (a missing setting, a contract version the core doesn't run) is skipped and the log
says why. See [Plugins and skills](../../concepts/plugins/).

A plugin that hands the person lists goes through the formatter, which applies the app's rules to them:

```ts
import { formatterPlugin, formatter } from "@mercury-fw/formatter";
import { jiraPlugin, type JiraDisplays } from "@mercury-fw/plugin-jira";

plugins: [
  formatterPlugin(
    jiraPlugin,
    formatter<JiraDisplays>({
      "issue-list": { item: (issue) => `${issue.key} ${issue.summary}\n${issue.url}`, empty: "No matching issues." },
    }),
  ),
],
```

`formatter` takes one rule per kind of list the plugin declares: the text of each item, or `{ item, empty }` when an
empty list needs its own text. A kind with no rule isn't shown. A kind the model would only show anyway, because it is
the answer (a link the person asked for), takes `always: true` in its rule: it's shown after the answer every time,
without the model calling `present`. A rule gets the texts of the person the turn is for as
a second argument, `(issue, t) => …`, and `empty` can be `(t) => t("app.jira.no-issues")` instead of a string: the
app's own keys go under `app.`, written in English in `locales/en.json` and translated in its other language files
(see [`i18n`](#i18n)). `mfw create` writes the Jira rule that way.

## `channels`

The channels people reach the agent through. Left out, the agent has only the terminal. A channel with no settings
stays silent and says so in the log. See [Channels](../../concepts/channels/).

## `auth`

The auth provider that tells a channel like HTTP who is calling: one, or a list tried in order (the first that
recognizes the caller decides). The HTTP channel doesn't start without one. See
[People and roles](../../concepts/people/).

## `directory`

Who the people are, and their roles. Without one, a person is whoever the channel says, with no roles; with one, the
agent talks only to the people it knows, and to nobody while the directory can't be reached.

## `vectorIndex`

Where the long-term memory is found by meaning: the summaries of past conversations and what the agent learned about
each person (`memory()`), the corrections to how a tool is used (`corrections()`), and searching past messages. See
[Memory](../../concepts/memory/#the-long-term-memory).

```ts
import { qdrantIndex } from "@mercury-fw/store-qdrant";

vectorIndex: qdrantIndex(),
```

Left out, the agent keeps no long-term memory, and `memory()` and `corrections()`, which need it, can't be declared:
a plugin that needs it (`needs: ["vectorIndex"]`) stops the agent at startup when it's left out (see [What a plugin can use](../../your-plugins/primitives/)). An index that can't start leaves the agent the same
way, said once in the log; an index that isn't answering yet only delays the memory until it does.

## `conversationStore`

Where every conversation is kept word for word, with its title: what a chat interface shows when it reopens a
conversation and lists them. The store only holds them: `archive()` writes the messages and `titles()` the titles
(see [Memory](../../concepts/memory/#the-archive-and-the-titles)), and a store none of the plugins uses gets a line
in the log at startup, since it stays empty. See [Memory](../../concepts/memory/#where-its-kept).

```ts
import { qdrantConversations } from "@mercury-fw/store-qdrant";

conversationStore: qdrantConversations(),
```

Left out, nothing is archived: no conversation is reopened or listed, there are no titles, and the HTTP channel
serves no conversation routes. A plugin that needs it (`needs: ["conversationStore"]`) stops the agent at startup
when it's left out. A store that can't start leaves the agent the same way, said once in the log.

## `access`

Who may talk to the agent and use what, on top of the directory.

| Field | |
|---|---|
| `unknown` | What to do with someone the directory doesn't know: `"refuse"` (the default) or `"allow"`, taking them as the channel says, with no roles. |
| `plugins` | Restricts a plugin, by name, to people holding one of the roles: `{ jira: { roles: ["support"] } }`. The terminal is exempt. |

What a refused person is told is the text `core.access.unknown`, which a language file changes like any other
(see [`i18n`](#i18n)).

## `i18n`

The languages the agent speaks, beyond English, and the time zone its people are in. See [Languages](../../concepts/languages/).

| Field | |
|---|---|
| `locales` | The app's language files, by language tag: `{ en, it }`, each imported from `locales/<tag>.json`. A file maps a text's key to its translation; `en` replaces the English texts it names, and also declares the app's own `app.` texts. |
| `defaultLocale` | The language of someone who hasn't picked one and whose app asks for none the agent has: `en` (the default) or a key of `locales`. Any other value stops the agent at startup. |
| `timeZone` | The time zone of someone who hasn't saved one and whose app says none, by its IANA name (`Europe/Rome`): every message reaches the model with the time there. The agent's machine's when left out; a value that isn't a zone's name stops the agent at startup. See [The time where the person is](../../concepts/languages/#the-time-where-the-person-is). |

## `persona`

Who the assistant is. Every field is optional, and a field left out takes the default.

| Field | |
|---|---|
| `name` | What the assistant is called (`Mercury` by default). At most 40 characters, on one line. |
| `identity` | The opening of the model's instructions: `You are Hermes, …`. |
| `tone` | The closing rules on how to answer. |

A scaffolded app writes the name once, as a `const`, and refers to it in `identity` and `tone`; the tone is written out
in full, one string per line, ready to edit. `{{assistant}}` in any text the model reads also becomes `name`: that's how
the plugins' fragments and skills, written without knowing what the assistant will be called, refer to it.

## `models`

The models the agent runs on, each given the job the core has for it, its role:

| Role | |
|---|---|
| `turn` | **Required.** The model that answers: every turn, the summary written when a conversation gets too long, and the checks a plugin runs on an answer. |
| `background` | The model for the work nobody is waiting on: a conversation's title, what the memory keeps of a conversation, the corrections it learns, the wiki's nightly review. Left out, it's the `turn` model. |
| `embedding` | The model that turns text into numbers for the memory found by meaning (see [`vectorIndex`](#vectorindex)). Needed with a vector index: an agent with one and no `embedding` model stops at startup and says so. Without a vector index nothing is embedded, and none is needed. |

A model runs on a **server**: the program, on your machine or another one, that holds it and answers for it. The config
declares the server once, with a provider package, and then the models on it. For an Ollama server that's
[`@mercury-fw/provider-ollama`](../../plugins/provider-ollama/), which every app `mfw create` makes has, and for a vLLM
server [`@mercury-fw/provider-vllm`](../../plugins/provider-vllm/), added by hand. The two declare in the same way:

- `ollama({ name, host, capacity, backgroundSlots })` declares the server, `vllm({ ... })` the same plus its `apiKey`;
- `server.model(name, settings)` declares a model that writes, on that server;
- `server.embedding(name, { capacity })` declares an embedding model on it.

A model's name is its name on the server. The same declaration in two roles is one model; two declarations with the
same name are two, each with its settings.

The server's fields:

| Field | |
|---|---|
| `name` | **Required.** What the app calls the server, `"gpu-box"`: the log, the traces and the errors use it. Two servers can't have the same one. |
| `host` | Its address, `http://gpu.example:11434`; `OLLAMA_HOST` when left out, `VLLM_HOST` for a vLLM server. With neither, the agent stops at startup. |
| `apiKey` | vLLM only: the key the server was started with, none for a server started without one. Left out, it's `VLLM_API_KEY`, only for the server at `VLLM_HOST`. |
| `capacity` | How many requests the server answers at the same time, all its models together: a whole number from 1 up, 1 when left out. See [What a server can take](#what-a-server-can-take). |
| `backgroundSlots` | How many of those requests the work nobody is waiting on may take at once (see [Work nobody waits on](#work-nobody-waits-on)): a whole number from 1 up, 1 when left out, below `capacity` when that's above 1 and only 1 with capacity 1 (anything else stops the agent at startup). With `capacity: 8, backgroundSlots: 2`, six requests are always free for the people talking to the agent. |

The settings of `server.model` say how the model generates, for every call on it, and how much of the server it may take. Every field is optional: a setting left out isn't sent, so the model's own value applies: on Ollama the one in its Modelfile, on vLLM the one in its `generation_config.json`.

| Field | |
|---|---|
| `think` | Whether the model reasons before it answers (on when left out). `false` for a model that doesn't support it: Ollama refuses its requests otherwise. A few models on vLLM ignore it (see [Reasoning](../../plugins/provider-vllm/#reasoning)). |
| `temperature` | How much room the less likely words get, from 0 up. Lower is more predictable: a model that guesses commands instead of reading how to write them guesses less at a low temperature. |
| `topP` | Before each word is picked, only the most likely ones whose probabilities add up to this are kept. Above 0, at most 1. |
| `topK` | Before each word is picked, only this many of the most likely ones are kept. A whole number from 1 up. |
| `capacity` | The model's own cap: how many of the server's requests it may take at once, from 1 to the server's `capacity`, which it is when left out. For a model the server only ever answers one request at a time for. `server.embedding` takes it too. |

An empty name, or a value out of its range, stops the agent at startup, and the log says which model and which field. At startup the log also says which servers there are, and what each role runs on:

```
[server] ollama: ollama at http://host.docker.internal:11434, capacity 4 (1 for background work)
[model] turn qwen3.8:27b on ollama: think on, temperature 0.2
[model] background: the turn's model
[model] embedding nomic-embed-text on ollama
```

A model with a cap of its own has it at the end of its line (`capacity 1`). `server defaults` takes the place of the settings when none is set.

Each value usually comes from `.env`, so the same app can run another model somewhere else with other values. A scaffolded app declares its server and its model above the config, and gives the model its roles:

```ts
import { defineMercuryConfig, envBoolean, envNumber } from "@mercury-fw/core";
import { ollama } from "@mercury-fw/provider-ollama";

const server = ollama({
  name: "ollama",
  capacity: envNumber("OLLAMA_CAPACITY"),
  backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),
});

const main = server.model(process.env.OLLAMA_MODEL, {
  think: envBoolean("OLLAMA_THINK", true),
  temperature: envNumber("OLLAMA_TEMPERATURE"),
  topP: envNumber("OLLAMA_TOP_P"),
  topK: envNumber("OLLAMA_TOP_K"),
});

export default defineMercuryConfig({
  // ...
  models: {
    turn: main,
    embedding: server.embedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),
  },
});
```

`envNumber(name, fallback?)` reads a number from the variable, and `envBoolean(name, fallback)` reads `true` or `false`.
An empty or missing variable gives the fallback: with none, as for the numbers above, the field is left out: the
model's own value applies to a setting, and the server's capacity and background slots are 1. Write one to have a default of your own, `envNumber("OLLAMA_TEMPERATURE", 0.2)`. Text
that isn't a number, or isn't `true` or `false`, stops the agent at startup with the variable's name. The variables are
listed in [Environment variables](../environment/#the-model).

To run the background work on a smaller model, declare it and give it the `background` role:

```ts
models: {
  turn: main,
  background: server.model("<smaller-model>", { think: false }),
  embedding: server.embedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),
},
```

To put a model on another machine, declare that server too, and the model on it:

```ts
const gpu = ollama({ name: "gpu-box", host: "http://gpu.example:11434", capacity: 2 });

models: { turn: gpu.model("<large-model>"), background: server.model("<smaller-model>") },
```

A plugin that needs a model of its own takes one in its configuration, `somePlugin({ model: server.model("<its-model>") })`: the agent decides which model it is, and the plugin gets it from Mercury with `ctx.modelFor` in its `build()`. When it runs on a server no role uses, that server has its `[server]` line in the log too, once the plugin asks for the model.

### What a server can take

`capacity` belongs to the server, not to each model, because what runs out is the server's: the graphics card that does
the computing, and its memory. Two models on one card share it. If each had a capacity of its own, the agent would send
the title of a conversation to the small model while the large one is writing an answer, thinking there's room, and the
answer would slow down for the person reading it. So every request to a server counts, whichever model it's for.

Set it to what the server really answers at the same time. On Ollama:

- one request at a time per model, unless the server's own `OLLAMA_NUM_PARALLEL` says otherwise. Each parallel request
  takes more memory, since each has its own context;
- several models stay loaded together only if they fit in memory. When they don't, Ollama unloads one to load the
  other, and each switch costs the time of loading a model. Keep `capacity: 1` there: with one request at a time the
  agent at least doesn't ask for the switch in the middle of an answer;
- some models are only ever answered one request at a time. Give such a model `capacity: 1` of its own and leave the
  server's higher: work on another model still finds room.

vLLM computes many requests together, each a little slower as others join, so there it's the number at which the answers
are still fast enough: see [What the server can take](../../plugins/provider-vllm/#what-the-server-can-take).

A capacity above what the server can do doesn't make it faster: it only lets background work in next to the answers.
Below it, background work waits more than it needs to. Measure on your own hardware.

One server is declared once. Two declarations of the same address stop the agent at startup, and so do two servers
with the same name: they'd be two queues for one machine, which don't know of each other.

A managed service limits something else: how many requests, or how many tokens (the pieces of words a model reads and
writes), a key may use per minute. A provider package for one declares those limits on its server; Ollama and vLLM have none.
There the answers count towards the minute and never wait, and the work nobody waits on starts only while there's room
in the last 60 seconds. When a server answers "too many requests" (a `429`), that work stops for as long as the server
asks, a minute if it doesn't say, while the request that was refused is tried again. That needs a provider package
whose errors are the AI SDK's own (`APICallError`), as `provider-vllm`'s are: `provider-ollama`'s aren't, so a `429` from a proxy in front of an
Ollama server is a failed request like any other.

### Work nobody waits on

Besides answering, the agent uses its models for work nobody is waiting on: a conversation's title, what the memory
keeps of a conversation, the corrections it learns, the index of the messages, the wiki's nightly review. A
server answers a limited number of requests at the same time (its `capacity`); one answering one at a time, while it
writes a title, makes the person who just wrote wait.

So that work waits for its turn. Each server has a queue, shared by all its models, and:

- an answer is never held back: from the moment a message arrives until its answer is out, it counts on the `turn`
  model's server;
- the work nobody waits on runs one model call at a time, and only when the answers leave a request of the server's
  `capacity` free, never more than `backgroundSlots` at once. On a server with capacity 1 it runs only while nobody
  is waiting for an answer;
- between two calls of the same work, an answer that arrived goes first;
- the work a plugin marks `"soon"` (a title, a correction, the index of the messages) goes before what can wait
  longer (what the memory keeps, the nightly review).

A plugin's own work of this kind (a job, see [Plugins](../../concepts/plugins/#after-a-turn-and-when-a-conversation-closes)) waits the same way.

Each server has its own queue: work on a `background` model on another server doesn't wait for the answers, on another
model of the same server it does.
When the agent stops, what's still waiting is dropped, and the trace says so. The [traces](../../concepts/traces/)
record each of these jobs (`background.job`): how long it waited, how long it took.

## `context`

What the model reads besides the conversation, by profile. See [Context](../../concepts/context/) for what a layer is.

```ts
const conversation = conversationWindow();
const teamWiki = wiki();
const rag = myRag({ ... });

plugins: [conversation, teamWiki, rag],
context: {
  profiles: {
    default: { conversation, layers: [teamWiki], budget: { maxChars: 4000 } },
    premium: { conversation, layers: [teamWiki, rag], budget: { maxChars: 12000 } },
  },
  assign: { premium: ["paid"] },
},
```

| Field | |
|---|---|
| `profiles` | The profiles by name; `default` is required. Each has `layers`, the plugins whose layers the model reads, in order, and `budget.maxChars`, how many characters of them at most (a whole number from 0 up). It may also name `conversation`, the plugin that keeps its conversations (`conversationWindow()` in an app made with `mfw create`, see [Memory](../../concepts/memory/#the-conversation)); left out, no conversation is kept, and the model reads each message alone. And it may set `maxSteps`, how many steps a turn of whoever has the profile takes at most (each step one call to the model, with the tools it calls): a whole number from 1 up, or `false` for no limit, for an interface that lets the person stop the answer; left out, 100. |
| `assign` | Which roles get which profile: `{ premium: ["paid"] }`. Someone holding roles for more than one gets the first profile listed here. Everyone else, and the terminal, gets `default`. |

A layer names the plugin itself, the same object as in `plugins`: declare the plugin once, in a constant, and use it in
both places. The agent stops at startup when a layer names a plugin that isn't in `plugins`, or one that adds nothing to
the context, when a profile lists the same plugin twice, when a budget isn't a whole number, or when `maxSteps` is
neither a whole number from 1 up nor `false`. The same for
`conversation`: the agent stops when it names a plugin that isn't in `plugins` or keeps no conversation, and when a
plugin in `plugins` keeps conversations but no profile names it. A plugin that couldn't load loses its layer (or its
conversation), said once in the log, and the agent starts anyway. In a space several people write in, the
conversation is kept by the profile of whoever wrote first.

These are the values the agent starts from. Someone holding `mercury.context-admin` can change a profile's budget, its
layers' order and its layers' knobs while the agent runs; those changes are kept in the data folder and win over
these until the configuration no longer allows them. See
[Changing it while the agent runs](../../concepts/context/#changing-it-while-the-agent-runs).

Left out, nothing is added to what the model reads, and no conversation is kept: the model reads each message alone.
A turn takes 100 steps at most.

## `output`

What a turn returns. See [What a turn returns](../../concepts/turn-output/).

```ts
import { toolOf } from "@mercury-fw/core";

output: { tool: toolOf(catalog, "catalog_query_build"), validate: validateQuery, retries: 2 },
```

| Value | The turn returns |
|---|---|
| `"text"`, or left out | the model's text |
| `{ tool: toolOf(plugin, name) }` | the whole result of the tool `name` of `plugin`, `display` included, once it's accepted; the model takes no further step |
| `{ schema }` | an object matching `schema` (a Zod schema, for one) |

Both objects take two more fields:

- `validate` checks each value the model gives: a function the plugin exports, returning `{ ok: true }` or
  `{ ok: false, error }`. The model is told `error` and tries again. A tool result with `ok: false` is refused
  before `validate` is asked.
- `retries` is how many times the model tries again after a refused or missing value: a whole number from 0 up, 2
  when left out. Once they're spent the turn fails with a `TurnOutputError`.

The agent doesn't start when the tool's plugin isn't in [`plugins`](#plugins), when `retries` isn't a whole number
from 0 up, or when one of its [`channels`](#channels) doesn't take the output (Google Chat takes text only, the HTTP
channel all three): the log names the channel and the output. Most of the time `tsc` says so before then: a
channel's type says what it takes, so an `output` one of the `channels` doesn't take is a type error on `output`
(`a channel in "channels" doesn't take the "tool" output`).

## `traces`

Where the record of what the agent does goes, event by event, and how much each event carries. See
[Traces](../../concepts/traces/).

```ts
import { jsonlTraces } from "@mercury-fw/trace-jsonl";

traces: { sink: jsonlTraces({ keepDays: 7 }), level: "meta" },
```

- `sink` is where the events go: `jsonlTraces()` writes a file per day in the agent's data folder, keeping the last
  `keepDays` days with activity (7 when left out).
- `level` is `meta` (names, outcomes, durations, sizes; the default) or `args` (also what the tools were given, the
  summary of an action waiting for confirmation, and the error messages). Anything else stops the agent at startup.

Left out, nothing is recorded. A sink that can't start (a read-only volume, say) leaves the agent without traces,
said once in the log, and the agent starts anyway.

## `version`

The app's own version, shown next to the framework's when a UI asks the HTTP channel which agent it's talking to
(`GET /version` answers `{ "ok": true, "version": "0.65.0", "app": { "version": "1.2.0" } }`). A scaffolded app sets it
to the `version` of its `package.json`, imported at the top of the file.

What it does:

- It shows the version as the app's `package.json` has it, with nothing checked: `1.2.0`, `1.2.0-beta.1` or anything
  else you write there, only trimmed of spaces around it.
- It's read when the app starts, so a new number shows once the app has been rebuilt and restarted (`mfw start`).

What it doesn't do:

- It doesn't move the number: it shows whatever the app's `package.json` says.
- It doesn't tell which commit is running, or whether there are changes nobody committed.
- It doesn't hide the number: `GET /version` needs no token, so anyone who reaches the HTTP channel's port sees it.
  Remove the line, or leave the field out, and only the framework's version is shown. An empty string counts as none.
