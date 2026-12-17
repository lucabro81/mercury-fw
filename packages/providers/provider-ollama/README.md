# Ollama provider

The models of a [Mercury](https://github.com/lucabro81/mercury-fw) agent on an [Ollama](https://ollama.com) server: `ollamaModel` declares a language model (the one the turns run on, the one for the work nobody waits on, a plugin's own), `ollamaEmbedding` the model the memory is embedded with. Every model it declares carries this provider, which the core builds it through, so the core itself knows no model server. The package moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/provider-ollama/).

## Contents

- [Adding it](#adding-it)
- [The server's address](#the-servers-address)
- [What it tells the core](#what-it-tells-the-core)
- [In production](#in-production)

## Adding it

Every app `mfw create` makes has it. By hand, `bun add @mercury-fw/provider-ollama` and declare the models in `mercury.config.ts`:

```ts title="mercury.config.ts"
import { envBoolean, envNumber } from "@mercury-fw/core";
import { ollamaEmbedding, ollamaModel } from "@mercury-fw/provider-ollama";

const main = ollamaModel(process.env.OLLAMA_MODEL, {
  think: envBoolean("OLLAMA_THINK", true),
  temperature: envNumber("OLLAMA_TEMPERATURE"),
  capacity: envNumber("OLLAMA_CAPACITY"),
});

models: {
  turn: main,
  embedding: ollamaEmbedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),
},
```

`ollamaModel(name, options)` takes the model's name on the server and, all of them optional:

- `think`, `temperature`, `topP`, `topK`: how it generates, on every call (one left out isn't sent, so the model's own value from its Modelfile applies; `think` is on unless it says `false`, for a model that doesn't reason);
- `capacity`: how many requests the server serves the model at once (1 when left out), and `backgroundSlots`, how many of them the work nobody waits on may take (1 when left out, below the capacity when that's above 1);
- `host`: the server's address (see below).

`ollamaEmbedding(name, { capacity, host })` takes the same two of them. A missing name, a value out of its range or no address stops the start, naming the model.

The package itself reads one variable, `OLLAMA_HOST`. The others an app made by `mfw create` has in its environment file (`OLLAMA_MODEL`, `OLLAMA_THINK`, `OLLAMA_TEMPERATURE`, `OLLAMA_TOP_P`, `OLLAMA_TOP_K`, `OLLAMA_CAPACITY`, `OLLAMA_BACKGROUND_SLOTS`, `OLLAMA_EMBEDDING_MODEL`) are read by its `mercury.config.ts`, as above, and named after Ollama by convention only.

## The server's address

A model runs on the server its `host` names, or on `OLLAMA_HOST` when it names none, without a trailing slash either way. There's no default: with neither, the start stops, since which server answers is a deployment's decision and a guess (`localhost`) would only move the error to the first turn. An Ollama on the Docker host is `http://host.docker.internal:11434` from inside the app's container.

Two models can run on two servers, a small one on the machine next to the app and a large one on a GPU box:

```ts
const main = ollamaModel("qwen3.8:27b", { host: "http://gpu.example:11434" });
const titles = ollamaModel("gemma4:12b");
```

## What it tells the core

Besides building the models, the provider answers what the core asks of a server:

- the startup lines, `[model] turn qwen3.8:27b on ollama http://gpu.example:11434: think on, server defaults, capacity 1`;
- whether the server answers, for `/health`'s `modelsReachable` (Ollama's `/api/tags`);
- the context window the server holds the turn model with now, for the REPL's context indicator (Ollama's `/api/ps`, `null` until the model is loaded, since Ollama can load it with a smaller window than its architecture allows);
- the model's quantization and capabilities, which [the model bench](../../dev/model-bench) records with a run (Ollama's `/api/show`);
- the model on Ollama's OpenAI-style endpoint (`<host>/v1`), for SkillOpt in `mfw bench train`.

## In production

The server has to be reachable from inside the app's container, at the address the models name: on a server, the address of the machine serving them, never `host.docker.internal` unless Ollama runs on that same machine. Pull every model the config names there first (`ollama pull <model>`), since a model the server doesn't have fails the first turn that uses it, not the start.

`capacity` should match what the server really serves at once: Ollama answers one request per model at a time unless its own `OLLAMA_NUM_PARALLEL` says otherwise. A capacity above it doesn't make the server faster, it only lets more work pile up behind the turns. Measure it on your own hardware before counting on it.
