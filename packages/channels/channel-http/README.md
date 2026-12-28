# HTTP channel

Lets any program talk to a [Mercury](https://github.com/lucabro81/mercury-fw) agent over HTTP: a web page you build, a mobile app, a script. Each message is one request, and the answer comes back as it's written, as a stream of **Server-Sent Events** (a standard way for a server to send a sequence of messages over one HTTP response). Next to it there are routes to confirm actions and to read what the agent holds: conversations, the memory, its plugins.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/channel-http/).

## Contents

- [Trying it on your machine](#trying-it-on-your-machine)
- [Adding it](#adding-it)
- [What a chat interface needs to know](#what-a-chat-interface-needs-to-know)
- [The API](#the-api)
- [In production](#in-production)

## Trying it on your machine

Create an app from the `minimal` template, which has the channel and [static tokens](../../auth/auth-static):

```bash
bun create mercury-agent http-agent --yes
cd http-agent
cp .env.example .env
```

In `.env`, fill in `OLLAMA_MODEL` as in [Your first agent](https://lucabro81.github.io/mercury-fw/getting-started/first-agent/). Then make a token for a test user:

```bash
bunx mfw auth-static new-token alice --display-name Alice
```

It prints the token, then a line: put that line in `.env`, inside the braces of `AUTH_STATIC_TOKENS`:

```bash title=".env"
AUTH_STATIC_TOKENS={"sha256:…": {"id":"alice","displayName":"Alice"}}
```

Start it, and the log says the channel is up:

```bash
bunx mfw start
bunx mfw logs mercury
```

```text
mercury-1  | [channel] http started
```

Now send a message as Alice. `-N` makes curl print the events as they arrive:

```bash
curl -N -X POST localhost:4100/turn \
  -H 'Authorization: Bearer <the token>' \
  -H 'Content-Type: application/json' \
  -d '{"text": "Hi! In one sentence, who are you?", "conversationId": "first"}'
```

The answer arrives in pieces (`text` events), then whole (`final`):

```text
event: text
data: {"chunk":" documents"}

event: text
data: {"chunk":"."}

event: final
data: {"text":"I am Mercury, an internal assistant with access to the team's wiki documents."}
```

Send the same `conversationId` again to continue the conversation (once the agent has let go of it, it comes back from the archive, on an agent with a conversation store). A wrong token gets `401` before anything runs.

## Adding it

An app from any template has all of this already. By hand, the channel and an auth provider:

```bash
bun add @mercury-fw/channel-http @mercury-fw/auth-oidc
```

```ts title="mercury.config.ts"
import { httpChannel } from "@mercury-fw/channel-http";
import { oidcAuth } from "@mercury-fw/auth-oidc";

channels: [httpChannel],
auth: oidcAuth,
```

Pick the auth provider by who calls: [OpenID Connect auth](../../auth/auth-oidc) for people logging in, [static auth](../../auth/auth-static) for a service in front of the agent and for tests; with several (`auth: [a, b]`), they're tried in order. Without one, or when none of them loads, the channel doesn't start and the log says why.

The channel listens inside the container on `HTTP_SURFACE_PORT` (`4100` when unset), so the compose file publishes that port. Under the `mercury` service in `docker-compose.yml`:

```yaml title="docker-compose.yml"
    ports:
      - "${HTTP_SURFACE_PORT:-4100}:${HTTP_SURFACE_PORT:-4100}"
```

`HTTP_SURFACE_RESUME_MAX_CHARS` sets how many characters of a reopened conversation come back to the model once Mercury has let go of it: unset, what the plugin keeping the conversation brings back (`conversationWindow({ reopen: { maxChars } })`), `0` to turn resuming off on this channel. See [how Mercury remembers a conversation](../../libs/core/README.md#how-mercury-remembers-a-conversation).

This version is written for version 7 of the channel contract, the one whose conversation and memory reads are there only when the agent keeps them, and needs the framework at 0.74 or later. A core with an older contract skips it, and the log says why.

## What a chat interface needs to know

- **Every conversation belongs to whoever opened it.** The same `conversationId` sent by someone else is a conversation of their own.
- **Confirmations** arrive as a `pending` event with a token for each choice; send the token back as the next message's `text`, or to `POST /confirm`. See [Confirmations](https://lucabro81.github.io/mercury-fw/concepts/confirmations/).
- **Logins** to the services plugins act on as the person arrive as a `login` event with a link, one for each service, and the turn ends there: its `final` text tells the person to log in and write again. They need `HTTP_SURFACE_PUBLIC_URL`, the address people's browsers reach the channel at, because the service sends them back to `<HTTP_SURFACE_PUBLIC_URL>/login/callback`.
- **Past conversations.** `GET /conversation` gives back a conversation's messages in order, so your interface can show it again when the person reopens it. Each answer comes with what the turn showed besides its text, in the order it happened (`trace`): the reasoning, each tool's status line and how it went, the confirmations it asked for, the logins. Each confirmation the person answered has a message of its own saying how it went. So a reopened conversation can look like it did live, not just questions and answers. Only on an agent that declares a conversation store (`conversationStore`) and keeps the conversations in it ([the archive](../../memory/archive)): on one with no store, the conversation routes answer `404`.
- **Conversation titles.** On an agent that declares [the titles](../../memory/titles) (an app from the `complete` template does), a few seconds after the first message the person writes in a conversation, the agent names it from that message and its answer (after the next message if it couldn't, for instance when the model can't be reached: until then the conversation has no title). `GET /conversations` and `GET /conversation` carry it as `title`, absent until there is one (show `preview` meanwhile), and `PATCH /conversation?id=…` with `{ "title": "…" }` renames it for the person. The agent never replaces a title the person chose. Read the list again shortly after the first turn's stream closes to pick the new title up.
- **The memory.** `GET /memory/scroll` pages through what the agent remembers about the person, only on an agent with a vector index (`404` otherwise). `GET /health` says whether the conversation store and the vector index answer (`conversationStoreReachable`, `vectorIndexReachable`, `null` for one the agent doesn't declare), and whether the servers its models run on do (`modelsReachable`).
- **Browsers on another origin** can call it: set `HTTP_SURFACE_CORS_ORIGIN` to your interface's origin.
- **Languages.** The texts the person reads that aren't the model's (a status line, a choice's label, a confirmation's reply) come in their language: the one they asked the agent for, else the one the request's `Accept-Language` header asks for, which browsers send on their own. A plain confirmation has one choice with an empty label, which your interface words itself (a "Confirm" button), and when the model wrote nothing because the turn is waiting for a confirmation, the `final` event says so with `pendingNote`, so your interface can hide that sentence next to its own confirmation. See [Languages](https://lucabro81.github.io/mercury-fw/concepts/languages/).
- **The time.** The model reads each message with the time the person wrote it, in their time zone: send the browser's in an `X-Time-Zone` header (`Intl.DateTimeFormat().resolvedOptions().timeZone` gives it), and offer it in your settings with `PATCH /me`, which saves it for the person. A zone they saved wins over the header. See [The time where the person is](https://lucabro81.github.io/mercury-fw/concepts/languages/#the-time-where-the-person-is).
- **The context, for admins.** On an agent that declares a [`context`](https://lucabro81.github.io/mercury-fw/reference/config/#context), people holding the role `mercury.context-admin` can see it (`GET /context`), change a profile's budget, its layers' order and its layers' knobs (`PATCH /context/profiles/{name}`), and read who changed what (`GET /context/changes`), without restarting the agent. See [Changing it while the agent runs](https://lucabro81.github.io/mercury-fw/concepts/context/#changing-it-while-the-agent-runs).
- **Answers that aren't text.** On an agent whose [`output`](https://lucabro81.github.io/mercury-fw/reference/config/#output) asks a turn to return a tool's result or an object matching a schema, the stream sends no `text` events: the `final` event carries `output` (`{ "mode": "tool", "value": … }`) next to the value as indented JSON in `text`, and a turn that couldn't return it ends with an `error` event whose `code` says why. See [What a turn returns](https://lucabro81.github.io/mercury-fw/concepts/turn-output/).
- **Which Mercury it is.** `GET /version` answers the framework's version (`{ "ok": true, "version": "0.59.0" }`) with no token, so your interface can show it anywhere, the login page included. When the app declares its own version (`version` in `mercury.config.ts`, which a new app sets to its `package.json`'s), it comes too, as `app.version`. See [`version`](https://lucabro81.github.io/mercury-fw/reference/config/#version) for what that number does and doesn't tell.

## The API

Every route and event, in detail. The same contract is an **OpenAPI document**, served raw at `GET /openapi.yaml` and published as [the HTTP API reference](https://lucabro81.github.io/mercury-fw/reference/http-api/) (its source is [`openapi.yaml`](./openapi.yaml), the single source of truth).

It's active whenever it's declared in `mercury.config.ts`'s `channels` with an auth provider; remove it there to turn the surface off. It listens on `HTTP_SURFACE_PORT` (default `4100`). Base URL `http://<host>:<port>`.

**Authentication.** Every route except `GET /openapi.yaml`, `GET /version`, `GET /login/callback` and the `OPTIONS` preflights needs `Authorization: Bearer <token>`, and the auth providers decide who the token belongs to: the first that recognizes it. A missing or refused token gets `401` with `WWW-Authenticate: Bearer` before anything runs. Then the core decides whether it talks to that person at all: someone the app's directory doesn't know gets `403` (unless the app lets unknown people in), and `503` when the directory can't be reached, both with `{ ok: false, error, reason }`, where `error` is what to tell them.

**Conversations belong to whoever opened them.** The session key is `<caller id>:<conversationId>`, so the same `conversationId` sent by someone else is a conversation of their own, and a confirmation token staged in your conversation can't be confirmed from theirs. Each authenticated caller also gets their own episodic memory, and their own area of the wiki when the agent declares one, as on Google Chat.

**CORS** is enabled on every response and every route answers an `OPTIONS` preflight, so a browser UI on another origin can call it. The allowed origin is `HTTP_SURFACE_CORS_ORIGIN` (default `*`: the token travels in a header, never in a cookie the browser would send on its own).

All responses are JSON except `POST /turn`, which streams `text/event-stream`. Every JSON response is either `{ "ok": true, ... }` or, on error, `{ "ok": false, "error": "<message>" }` with HTTP `400`/`401`/`500`.

### `POST /turn`

Runs one conversational turn; the reply streams back as Server-Sent Events.

**Request body** (`application/json`):

| field | type | required | description |
|---|---|---|---|
| `text` | string | yes, unless `opening` or `resume` | The user message. A bare confirmation token here confirms a staged action (see the `pending` event) without invoking the model; when the action hands its result back to the model, the model's answer streams on this same request. |
| `opening` | `true` | no | The assistant speaks first, before the person writes anything: what a UI asks right after someone signs in, when `GET /me` says the assistant doesn't know their name. It introduces itself and asks how to call them, and saves the answer once they give it. For someone it already knows, the stream is a single `final` with an empty text. Needs `conversationId`; `text` is ignored. |
| `resume` | `true` | no | The turn a `POST /confirm` answered `resume: true` for: the model answers on what the confirmed action handed back. Needs `conversationId`; `text` is ignored. With nothing left to resume (more than five minutes after the confirmation, a restart in between, or a turn already resumed), the stream is a single `final` whose text says the answer is no longer available, in the person's language. |
| `conversationId` | string | no | Opaque, client-owned id that continues one of your conversations: letters, digits, `-` and `_`, up to 128 characters (a UUID fits) once surrounding whitespace is trimmed, `400` otherwise. Sent again, however long after, it continues that conversation, rebuilt from the archive if Mercury had freed it (see `HTTP_SURFACE_RESUME_MAX_CHARS`). Omitted ⇒ a fresh one-off session that can't be continued. |

**Responses**: `200 text/event-stream` (the events below); `400` if `text` is missing, an opening has no `conversationId`, the body isn't JSON, or `conversationId` has other characters than the ones above.

**Languages.** Every text a person reads that isn't the model's (a refusal, a tool's status line, a choice's label, a confirmation's reply, the login page) is in their language: the one they asked the assistant for, else the one the request's `Accept-Language` header asks for (what browsers send on their own), else the app's default. The responses of `POST /turn` and `POST /confirm`, a refusal and the login page say which with `Content-Language` (as it stood when the response started: a language picked during a turn counts from the next one).

**Time zone.** The model reads each message with the time the person wrote it, in their time zone: the one they saved, else the one the request's `X-Time-Zone` header names (an IANA name such as `Europe/Rome`, what `Intl.DateTimeFormat().resolvedOptions().timeZone` gives in a browser), else the app's. A UI saves the person's with `PATCH /me`.

Reasoning and answer text arrive as **incremental deltas**, never one finished block, so a UI renders them live; treat the `final` event as the authoritative text. **To cancel** a turn (e.g. a generation that's diverging), close the connection: Mercury aborts the in-flight generation. Any connection that closes mid-turn cancels it, a page reload included. Nothing of the half answer is kept: once the model was answering, the conversation's transcript keeps your message and an answer marked `interrupted` (see `GET /conversation`); an opening, or a turn still waiting behind another, leaves nothing.

**SSE events**, each `event: <name>` followed by `data: <json>`:

| event | data | when |
|---|---|---|
| `reasoning` | `{ chunk, id }` | a model reasoning delta |
| `reasoning_end` | `{ id, failed }` | a reasoning block ends |
| `tool` | `{ label, detail, toolCallId, name }` | a tool call starts; `name` is the tool the model called, absent when Mercury is saving something to memory |
| `tool_finish` | `{ toolCallId, outcome }` | a tool call settles (`outcome`: `success` \| `failed` \| `pending`) |
| `text` | `{ chunk }` | an answer-text delta |
| `pending` | `{ command, token, choices }` | a confirm-required action was staged; send a token back to confirm it, as a later `/turn` `text`, or via `POST /confirm`. `choices` is every way to answer (`{ token, label }`, in order, each label in the caller's language; one with an empty `label` for a plain staging, which the UI words itself, a "Confirm" button): the others die with the one sent |
| `login` | `{ service, url }` | the caller isn't logged in to `service` yet, which a plugin acts on as them: show them `url` to open (the model never gets it). One per service; the turn ends after the step that asked, its `final` text telling them to log in and write again |
| `final` | `{ text, pendingNote?, output? }` | the complete answer (also emitted for a token confirmation, with no model turn). `pendingNote` is there when the model wrote nothing because the turn staged an action: the core's stand-in sentence `text` begins with (then any list the turn surfaced). A UI showing its own confirmation hides it; the conversation's transcript keeps it. `output` is there when the agent's `output` asks a turn to return a tool's result or an object matching a schema instead of text: `{ mode: "tool" \| "schema", value }`, with `text` the value as indented JSON, and no `text` event before it (see [What a turn returns](https://github.com/lucabro81/mercury-fw/blob/main/apps/docs/src/content/docs/concepts/turn-output.md)) |
| `error` | `{ message, code?, attempts?, lastError? }` | the turn failed mid-stream. `code` is there when it didn't return the output the agent asks for: `output-missing` (the model never gave one), `output-invalid` (the tool or the validator refused it), `output-tool-unavailable` (the tool isn't offered to the caller); `attempts` is how many times the model tried, `lastError` the error it was last told |

```bash
curl -N -X POST http://localhost:4100/turn \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $TOKEN" \
  -d '{"text":"Quante issue nel progetto KAN?","conversationId":"c1"}'
```

### `GET /login/callback`

Where a person comes back after logging in to a service a plugin acts on as them (Jira, Bitbucket): the `login` event's `url` sends them to the service, and the service sends their browser here with `code` and `state`. Mounted only with `HTTP_SURFACE_PUBLIC_URL`, at `<HTTP_SURFACE_PUBLIC_URL>/login/callback`, which is the URL to register as a callback on the service's app (the Atlassian 3LO app, the Bitbucket consumer people log in through). No bearer token: the browser has none here, and the `state` Mercury issued for that person, single-use and valid for ten minutes, is what ties the request to their login. Answers with a plain-text page saying how it went, in the language the browser asks for (`Accept-Language`), else the app's default; a login that failed reads in the language of the person who started it.

Whoever opens the link and accepts decides which account gets linked: a link belongs to the person it was shown to, and someone else accepting it would link their own account to that person's Mercury identity. A UI should say so next to the link. Checking the linked account against the person is [#179](https://github.com/lucabro81/mercury-fw/issues/179).

### `POST /link`

A code for linking another of the caller's accounts to them, for the UI to show: `{ ok: true, code, expiresAt }`, or `400` with the reason when there's none. The person sends the code from the other account, on any channel, twice: the first time Mercury says whom the account would be linked to, the second time it links it, and from then on both accounts are one person (one private area, the same roles). The code lasts ten minutes, works once, and only the caller sees it; the model never does. It belongs to the first account that sends it, so it should be sent in a one-to-one conversation, never in a shared space where someone else could send it first. Over HTTP only an account the instance already admits can send it (anyone else is refused before the turn), so an account a closed instance doesn't know links from a chat.

### `PATCH /me`

Saves the caller's time zone, for a UI's settings: body `{ timeZone }`, an IANA name such as `Europe/Rome`; returns `{ ok: true, timeZone }` as saved (`europe/rome` is saved as `Europe/Rome`), or `400` with the reason for what isn't a zone's name (a fixed offset such as `+02:00` isn't one) and for a body without it. From then on the caller's turns are stamped with the time there, whatever `X-Time-Zone` says. Not there on a core without settings.

### `PATCH /conversation`

Renames one of the caller's conversations: `?id=<conversationId>`, body `{ title }`; returns `{ ok: true, title }` with the title as saved (trimmed). A title has at most 100 characters, on one line: an empty one, a longer one or one with a line break is `400` with the reason, as are a missing or malformed `id` and a body without `title`. `404` when no conversation of the caller's has that id: only a conversation with at least one turn in the archive can be renamed. Mercury never replaces a title the person chose. Not there on an agent with no conversation store (`404`).

### The `/context` routes

For an admin area that changes the instance's [context](https://lucabro81.github.io/mercury-fw/concepts/context/) while it runs. Only on an instance that declares a `context` (`404` otherwise), only for callers holding the `mercury.context-admin` role (`403` otherwise).

| Route | |
|---|---|
| `GET /context` | `{ ok: true, profiles }`: every profile, `default` first, with the roles it's given to (`assignedTo`), its budget (`maxChars`) and its layers in order, each with its `scope` and its `knobs` (each knob's spec, and its `value` in that profile). |
| `PATCH /context/profiles/{name}` | Body `{ maxChars?, order?, knobs? }`: a new budget, the profile's layers by plugin name in a new order (the same ones, each once), knob values by plugin and knob (`{ "rag": { "topK": 8 } }`, `null` back to the default). Returns `{ ok: true, profile }` as it now runs. Checked whole and applied whole: `400` with the reason for a change that doesn't fit, `404` for a profile that doesn't exist. Applies from the next turn; a conversation already open keeps its `session` layers. Kept across restarts. |
| `GET /context/changes?limit=<n>` | `{ ok: true, changes: [{ at, by, profile, before, after }] }`, newest first, 50 unless `limit` (1 to 500) says otherwise: who (the person's key) changed what, and the values before and after (a knob at its default is `null`). |

### `POST /confirm`

Explicit alternative to re-sending a token as `/turn` `text`. Body `{ token, conversationId }`; returns `{ ok: true, resolved: true, text }` when the token was a pending confirmation (`text`: the core's reply in the caller's language, "Confirmed and done." or the failure, never the action's raw result), `{ ok: true, resolved: false }` otherwise. When the confirmed action hands its result back to the model, it returns `{ ok: true, resolved: true, resume: true }` instead: open `POST /turn { resume: true, conversationId }` to hear the model's answer. `400` if `token` or `conversationId` is missing, or the id has other characters than `/turn` accepts. Never invokes the model.

### Read-only introspection

All `GET`, all JSON, all reporting state already held in-process. `/conversation` and `/conversations` exist only on an agent with a conversation store, `/memory/scroll` only on one with a vector index: on any other they answer `404`, as an unknown route does. They need an authenticated caller and show only what belongs to them: their conversations, confirmations, tool calls and memory. Someone else's data doesn't exist as far as a caller can tell. `/manifest` lists what the caller is offered (a plugin acting as Mercury only for someone allowed to use it), and only `/health` is the same for everyone.

| endpoint | `data` on success |
|---|---|
| `GET /conversation?id=<conversationId>&limit=<n>&offset=<cursor>` | `{ messages: [{ role, content, interrupted?, trace?, pendingNote?, confirmation?, timestamp }], nextOffset, title? }`: one of your conversations, its durable transcript in order, each answer as you saw it with the lists it showed (empty for an id that isn't yours). An answer whose turn was cancelled has `interrupted: true` and an empty `content`: the question before it was left unanswered. An answer's `trace` is what its turn showed besides the text, in order, as the events above showed it: each reasoning block in full, each status line with its tool and outcome, each confirmation staged (its command and its choices' labels, named by an `id`, never a token), each login asked for (its service, never the link); up to the stop for a cancelled turn. `pendingNote` is the turn's `final` one. A message with `confirmation: { id, status, choice? }` says how the staged action with that `id` (its trace entry) was resolved (`ok`, `failed`, or `resume`, whose answer is the next message): its `content` is the reply you got, empty for `resume`. Answers archived before these fields have none of them. `400` if `id` is missing or has other characters than `/turn` accepts |
| `GET /conversations?limit=<n>` | `{ conversations: [{ conversationId, lastTimestamp, preview, title? }] }`: your conversations, most-recently-active first; the preview is the newest message that shows something, so the question when the last answer was interrupted |
| `GET /manifest` | `{ manifest: { coreApiVersion, plugins: [{ name, apiVersion, active, skills, hasBuild, customStatus }], activeClis, skills } }` |
| `GET /confirmations` | `{ pending: [{ sessionKey, summary, expiresAt }] }`: your pending confirmations; tokens are deliberately never included |
| `GET /me` | `{ name, language, timeZone }`: how you asked the assistant to call you, the language you asked it to use and the time zone you saved, `null` when you never said; `language` and `timeZone` are missing on a core that doesn't know them, and the route isn't there on a core older than this channel |
| `GET /tool-log` | `{ entries: [...] }`: the tool calls of your recent turns |
| `GET /health` | `{ uptimeSeconds, memory, conversationStoreReachable, vectorIndexReachable, modelsReachable }`: whether each answers, `null` for a store or an index the agent doesn't declare; `modelsReachable` only when every server the declared models run on answers |
| `GET /memory/scroll?collection=<name>&limit=<n>&offset=<cursor>` | one page of your points in a space of the vector index kept per person (`verbatim_archive`, `episodic_memory`, `semantic_facts`), each with its whole payload (a verbatim answer's `displays` and `calls` included, and an interrupted answer's `interrupted: true` with the note the model gets in its `content`); `400` for any other |
| `GET /openapi.yaml` | the OpenAPI document for this surface (`text/yaml`) |

Conversation history and the conversation list are backed by the durable verbatim archive; they degrade to empty when the vector store is unreachable.

**Titles.** On an agent that declares `@mercury-fw/titles`, a few seconds after the first turn the person wrote in a conversation, Mercury names it from that first question and its answer (after the next turn if it couldn't, for instance with the model unreachable: until then the conversation has no title), and the title stays the same from then on; the person can rename it (`PATCH /conversation`), and Mercury never replaces a title they chose. `title` is there on both `GET /conversation` and `GET /conversations` once the conversation has one; until then, `preview` is what there is to show. A UI that wants the title of a new conversation reads the list again shortly after the turn's stream closes.

### `GET /version`

Which Mercury this is, for a UI to show: `{ ok: true, version }`, the framework's version as `major.minor.patch` (`"0.59.0"`), the one of `@mercury-fw/core`, not this channel's own. When the app's config declares its own version (`version` in `mercury.config.ts`, its `package.json`'s, as a scaffolded app does), it comes too, as it is: `{ ok: true, version: "0.65.0", app: { version: "1.2.0" } }`. A new one shows once the app is rebuilt. It needs no token, so anyone who reaches the port sees both.

## In production

- **HTTPS in front.** The channel serves plain HTTP, and every request carries a bearer token: put a proxy with HTTPS in front of it (Caddy, nginx, the platform's load balancer), or keep it on a private network when only a service in front calls it.
- **The port.** Publish `HTTP_SURFACE_PORT` only to the proxy, not to the whole network, when the proxy runs on the same host.
- **`HTTP_SURFACE_PUBLIC_URL`** is the address people's browsers reach the channel at, through the proxy (`https://mercury.example.com`). With it, people log in to the services plugins act on as them; register `<HTTP_SURFACE_PUBLIC_URL>/login/callback` on each of those services' apps. Without it nobody can log in.
- **`HTTP_SURFACE_CORS_ORIGIN`** set to your interface's origin, instead of `*`, when a browser interface on another address calls the channel.
- **The auth provider** has its own needs: see [OpenID Connect auth](../../auth/auth-oidc#in-production) or [static auth](../../auth/auth-static#in-production).
