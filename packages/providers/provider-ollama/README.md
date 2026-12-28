# Ollama provider

An [Ollama](https://ollama.com) server and the models a [Mercury](https://github.com/lucabro81/mercury-fw) agent runs on it. `ollama({ name })` declares the server, with how many requests it takes at once; its `model` declares a language model on it (the one the turns run on, the one for the work nobody waits on, a plugin's own), its `embedding` the model the memory is embedded with. The core builds every model through the server it was declared on, so it knows no model server itself. The package moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/provider-ollama/).

## Contents

- [Adding it](#adding-it)
- [The server's address](#the-servers-address)
- [What the server can take](#what-the-server-can-take)
- [What it tells the core](#what-it-tells-the-core)
- [In production](#in-production)

## Adding it

Every app `mfw create` makes has it. By hand, `bun add @mercury-fw/provider-ollama` and declare the server, then the models on it, in `mercury.config.ts`:

```ts title="mercury.config.ts"
import { envBoolean, envNumber } from "@mercury-fw/core";
import { ollama } from "@mercury-fw/provider-ollama";

const server = ollama({
  name: "ollama",
  capacity: envNumber("OLLAMA_CAPACITY"),
  backgroundSlots: envNumber("OLLAMA_BACKGROUND_SLOTS"),
});

const main = server.model(process.env.OLLAMA_MODEL, {
  think: envBoolean("OLLAMA_THINK", true),
  temperature: envNumber("OLLAMA_TEMPERATURE"),
});

models: {
  turn: main,
  embedding: server.embedding(process.env.OLLAMA_EMBEDDING_MODEL ?? "nomic-embed-text"),
},
```

`ollama(options)` takes:

- `name`, required: what the app calls the server, in the startup log, the traces and the errors. Each server has its own;
- `host`: its address (see [The server's address](#the-servers-address));
- `capacity`: how many requests it answers at once, all its models together (1 when left out), and `backgroundSlots`, how many of them the work nobody waits on may take (1 when left out, below the capacity when that's above 1). See [What the server can take](#what-the-server-can-take).

`server.model(name, options)` takes the model's name on the server and, all of them optional:

- `think`, `temperature`, `topP`, `topK`: how it generates, on every call (one left out isn't sent, so the model's own value from its Modelfile applies; `think` is on unless it says `false`, for a model that doesn't reason);
- `capacity`: the model's own cap, how many of the server's requests it may take at once, at most the server's (which it is when left out).

`server.embedding(name, { capacity })` takes the cap only. A missing name, a value out of its range or no address stops the start, naming the server, and the model when the mistake is the model's.

The package itself reads one variable, `OLLAMA_HOST`. The others an app made by `mfw create` has in its environment file (`OLLAMA_MODEL`, `OLLAMA_THINK`, `OLLAMA_TEMPERATURE`, `OLLAMA_TOP_P`, `OLLAMA_TOP_K`, `OLLAMA_CAPACITY`, `OLLAMA_BACKGROUND_SLOTS`, `OLLAMA_EMBEDDING_MODEL`) are read by its `mercury.config.ts`, as above, and named after Ollama by convention only.

## The server's address

The server is at its `host`, or at `OLLAMA_HOST` when it names none, without a trailing slash either way. There's no default: with neither, the start stops, since which server answers is a deployment's decision and a guess (`localhost`) would only move the error to the first turn. An Ollama on the Docker host is `http://host.docker.internal:11434` from inside the app's container.

Two models can run on two servers, a small one on the machine next to the app and a large one on a GPU box:

```ts
const gpu = ollama({ name: "gpu-box", host: "http://gpu.example:11434", capacity: 2 });
const local = ollama({ name: "local" });

models: { turn: gpu.model("qwen3.8:27b"), background: local.model("gemma4:12b") },
```

Declare each server once and put all its models on it. The same address declared twice stops the start, and so do two servers with one name.

## What the server can take

The capacity is the server's, not a model's, because what runs out is the GPU and its memory, and every model on the server shares them. The core keeps one queue per server: an answer someone waits for always goes, and the work nobody waits on (titles, the memory's captures, the nightly review) starts only when the answers leave a request free, whichever model either is for.

What Ollama answers at once depends on its own settings:

- **Parallel requests.** One request per model at a time, unless the server's `OLLAMA_NUM_PARALLEL` says otherwise. Every parallel request has its own context, so more of them take more memory. With `OLLAMA_NUM_PARALLEL=4` and one model, `capacity: 4` is the match.
- **Several models.** Models stay loaded together only if they fit in memory. When they don't, Ollama unloads one to load the other, and every switch costs a load: with `capacity: 1` background work on the second model at least never asks for it during an answer. When they do fit they still share the GPU, so two requests at once are each slower than one alone.
- **A model below the rest.** Some models are only ever answered one request at a time, whatever `OLLAMA_NUM_PARALLEL` says. Give that model `capacity: 1` of its own and leave the server's as it is: its background work waits for it to be free, and the other models' goes on.

`backgroundSlots` is how much of the capacity the work nobody waits on may take. With `capacity: 4, backgroundSlots: 1`, three requests are always free for the people talking to the agent.

A capacity above what the server can do doesn't make it faster, it only lets background work in next to the answers. Answers aren't limited by it: how many reach Ollama at once depends on how many people are writing, and Ollama queues what it can't take. Measure on your own hardware before counting on a number.

## What it tells the core

Besides building the models, the server answers what the core asks of it:

- the startup lines, `[server] gpu-box: ollama at http://gpu.example:11434, capacity 2 (1 for background work)` and `[model] turn qwen3.8:27b on gpu-box: think on, server defaults`;
- whether it answers, for `/health`'s `modelsReachable` (Ollama's `/api/tags`);
- the context window it holds the turn model with now, for the REPL's context indicator (Ollama's `/api/ps`, `null` until the model is loaded, since Ollama can load it with a smaller window than its architecture allows);
- a model's quantization and capabilities, which [the model bench](../../dev/model-bench) records with a run (Ollama's `/api/show`);
- a model on Ollama's OpenAI-style endpoint (`<host>/v1`), for SkillOpt in `mfw bench train`.

## In production

The server has to be reachable from inside the app's container, at the address its declaration names: on a server, the address of the machine serving the models, never `host.docker.internal` unless Ollama runs on that same machine. Pull every model the config names there first (`ollama pull <model>`), since a model the server doesn't have fails the first turn that uses it, not the start.

Set `capacity` together with Ollama's `OLLAMA_NUM_PARALLEL` (see [What the server can take](#what-the-server-can-take)), and check it with the people you expect: the traces say how long background work waited (`background.job`'s `waitedMs`).
