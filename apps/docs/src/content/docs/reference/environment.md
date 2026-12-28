---
title: Environment variables
description: The settings the core reads from .env, and where to find each plugin's.
sidebar:
  order: 3
---

An app reads its settings from `.env`, at the root of the app, which is never committed: it holds what changes from
one machine to another and every secret. `mfw create` writes `.env.example` with every variable the chosen pieces
read; copy it to `.env` and fill it in. After changing it, `mfw start` applies the change.

These are the core's, and the models', which the app's config and its provider packages read: the `OLLAMA_*` ones are for the models on an Ollama server, as in every app `mfw create` makes, and an app with none there needs none of them. Each plugin's are on [its page](../../plugins/).

## The model

| Variable | |
|---|---|
| `OLLAMA_HOST` | **Required** for an app with models on Ollama, unless every Ollama server in the config names its own `host`. Its address, read by [`@mercury-fw/provider-ollama`](../../plugins/provider-ollama/). Ollama on the machine running Docker is `http://host.docker.internal:11434`. |
| `VLLM_HOST`, `VLLM_API_KEY` | For an app with models on a vLLM server: its address, required unless every such server in the config names its own `host`, and its key, when it has one. Read by [`@mercury-fw/provider-vllm`](../../plugins/provider-vllm/). |
| `OLLAMA_MODEL` | **Required** in a scaffolded app. The chat model. It must support tool calling. |
| `OLLAMA_EMBEDDING_MODEL` | The model that turns text into numbers for the long-term memory (`nomic-embed-text` when unset). |
| `TURN_STALL_TIMEOUT_MS` | How long an answer on a streaming channel (HTTP) waits for the model's next word before it stops with an error (default `120000`, two minutes; `0` turns it off). Time spent in a tool doesn't count. |

Which models the agent runs on, and how each generates, is the config's [`models`](../config/#models) section: a
scaffolded app reads the two models' names above, and the chat model's settings and its server's limits below, from
these variables. Left empty, a setting is the model's own.

| Variable | |
|---|---|
| `OLLAMA_THINK` | `false` for a model that doesn't support thinking (reasoning before it answers). Empty: on. |
| `OLLAMA_TEMPERATURE` | The model's temperature, from 0 up: lower is more predictable. |
| `OLLAMA_TOP_P` | Only the most likely words whose probabilities add up to this are kept: above 0, at most 1. |
| `OLLAMA_TOP_K` | Only this many of the most likely words are kept: a whole number from 1 up. |
| `OLLAMA_CAPACITY` | How many requests the Ollama server answers at the same time, all its models together: a whole number from 1 up. Empty: 1. See [What a server can take](../config/#what-a-server-can-take). |
| `OLLAMA_BACKGROUND_SLOTS` | How many of those the work nobody waits on may take at once: below the capacity when it's above 1, only 1 with capacity 1. Empty: 1. |

## Memory

| Variable | |
|---|---|
| `WIKI_VAULT_PATH` | Where the wiki lives (`@mercury-fw/wiki`, unless `wiki({ vaultPath })` names another folder): in a scaffolded app, the Docker volume mounted at `/app/wiki-vault`. Required by an app that declares the wiki that way. Mercury itself reads it only to copy over, once, what an older version kept in the vault. |
| `MERCURY_DATA_PATH` | **Required.** Where the agent keeps its own state: the linked accounts, how each person wants to be called, the notes of the actions waiting for confirmation, the plugins' data, the traces, the context's settings and change log. In a scaffolded app, the Docker volume mounted at `/app/data`. An agent that used to keep them in the wiki's `.mercury/` folder copies them here on its first start, and leaves the old folder where it is. |
| `QDRANT_URL` | Qdrant, the vector index and the conversation store of an app with `@mercury-fw/store-qdrant` (default `http://qdrant:6333`, the service the app's compose file starts). |
| `SESSION_IDLE_TIMEOUT_MS` | How long a quiet conversation keeps its history in memory (default 30 minutes). |
| `SESSION_CAPTURE_MESSAGE_THRESHOLD` | How many new messages of a person in a conversation, theirs and the answers, make the memory write a summary (`@mercury-fw/memory`, unless `memory({ captureEvery })` says otherwise; default 6). |

The length of the memory's vectors comes from the embedding model, found when the agent starts: older
`QDRANT_*_VECTOR_SIZE` variables aren't read anymore.

[Memory](../../concepts/memory/) explains what each of these is for.
