# vLLM provider

A [vLLM](https://docs.vllm.ai) server and the models a [Mercury](https://github.com/lucabro81/mercury-fw) agent runs on it. vLLM is a program that holds a language model in a graphics card's memory and answers requests for it over HTTP, many at the same time. `vllm({ name })` declares the server in the app's config, with its key and how many requests it takes at once; its `model` declares a language model on it, or an adapter (a small trained addition to a model, see [Adapters](#adapters)), its `embedding` the model the memory is embedded with. The package moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/provider-vllm/).

## Contents

- [vLLM or Ollama](#vllm-or-ollama)
- [Starting a server](#starting-a-server)
- [Adding it](#adding-it)
- [The address and the key](#the-address-and-the-key)
- [Reasoning](#reasoning)
- [Adapters](#adapters)
- [The embedding model](#the-embedding-model)
- [What the server can take](#what-the-server-can-take)
- [What it tells the core](#what-it-tells-the-core)
- [Moving from Ollama](#moving-from-ollama)
- [In production](#in-production)

## vLLM or Ollama

[Ollama](../provider-ollama) is the simpler of the two: it downloads a model when you ask, swaps models as they're needed, and runs on a laptop. It's what every app `mfw create` makes starts with, and one person at a time is what it does best.

vLLM takes more to set up and gives something back for it:

- it answers several people at once much better, since it computes their requests together instead of one after the other;
- it serves adapters next to the model they were trained on, so a model trained for one task costs little more memory;
- it runs the weights as they're published on [Hugging Face](https://huggingface.co), where a new model usually shows up first.

It also wants a graphics card, and one server holds one model, loaded when it starts and kept there. An app can use both, for example with the answers on vLLM and the embeddings on Ollama.

## Starting a server

vLLM comes as a Docker image, `vllm/vllm-openai` (NVIDIA publishes one of its own for its machines, `nvcr.io/nvidia/vllm`). This starts a server with Qwen3.8 27B, on a machine with an NVIDIA card and Docker set up to use it:

```bash
docker run --gpus all --ipc=host -p 8000:8000 \
  -v ~/.cache/huggingface:/root/.cache/huggingface \
  vllm/vllm-openai:v0.35.0 \
  --model Qwen/Qwen3.8-27B-FP8 \
  --max-model-len 65536 \
  --gpu-memory-utilization 0.8 \
  --reasoning-parser qwen3 \
  --enable-auto-tool-choice --tool-call-parser qwen3_coder \
  --api-key "$VLLM_API_KEY"
```

The first start downloads the model, tens of gigabytes; the next ones only load it, which still takes minutes. What the options are for:

- `--model`: the model, by its name on Hugging Face. It's also the name the app calls it by, unless `--served-model-name` gives it another;
- `--max-model-len`: the longest conversation it reads, in tokens (pieces of words). Longer takes more memory;
- `--gpu-memory-utilization`: how much of the card's memory vLLM takes for itself, from 0 to 1. It takes it all at the start, so leave room when something else uses the card. On a machine whose card and processor share one memory (a DGX Spark) leave more;
- `--reasoning-parser`: how to tell the model's reasoning from its answer. **Without it the reasoning ends up in the answer** people read;
- `--enable-auto-tool-choice` and `--tool-call-parser`: how to read the model's tool calls. **Without them vLLM refuses every request that has tools**, which for an agent is nearly all of them;
- `--api-key`: the key a request must bring. Without it anyone who reaches the port can use the model.

The two parsers depend on the model. vLLM lists them [for the reasoning](https://docs.vllm.ai/en/latest/features/reasoning_outputs/) and [for the tools](https://docs.vllm.ai/en/latest/features/tool_calling/), and [its recipes](https://recipes.vllm.ai) have the whole command for many models. The model has to support tool calling.

To see that it's up, and by which names it serves its models:

```bash
curl -H "Authorization: Bearer $VLLM_API_KEY" http://localhost:8000/v1/models
```

## Adding it

`mfw create` doesn't offer it yet: it goes in an app by hand. `bun add @mercury-fw/provider-vllm`, then declare the server and the models on it in `mercury.config.ts`:

```ts title="mercury.config.ts"
import { vllm } from "@mercury-fw/provider-vllm";

const gpu = vllm({ name: "gpu-box", capacity: 4 });

const main = gpu.model("Qwen/Qwen3.8-27B-FP8", { think: true, temperature: 0.6 });

models: {
  turn: main,
},
```

and in `.env`, where the server is and its key:

```bash
VLLM_HOST=http://gpu.example:8000
VLLM_API_KEY=
```

An app that no longer uses Ollama at all can drop `@mercury-fw/provider-ollama` and its `OLLAMA_*` variables. One that keeps a model there declares both servers, each with its own name.

`vllm(options)` takes:

- `name`, required: what the app calls the server, in the startup log, the traces and the errors. Each server has its own;
- `host` and `apiKey`: see [The address and the key](#the-address-and-the-key);
- `capacity`: how many requests it answers at once, all its models together (1 when left out), and `backgroundSlots`, how many of them the work nobody waits on may take (1 when left out, below the capacity when that's above 1). See [What the server can take](#what-the-server-can-take).

`gpu.model(name, options)` takes the name the server serves the model with and, all of them optional:

- `think`: whether the model reasons before it answers, on unless it says `false` (see [Reasoning](#reasoning));
- `temperature`, `topP`, `topK`: how it generates, on every call. One left out isn't sent, so the model's own value applies, the one in the `generation_config.json` published with it;
- `capacity`: the model's own cap, how many of the server's requests it may take at once, at most the server's (which it is when left out).

`gpu.embedding(name, { capacity })` takes the cap only. A missing name, a value out of its range or no address stops the start, naming the server, and the model when the mistake is the model's.

## The address and the key

The server is at its `host`, or at `VLLM_HOST` when it names none. There's no default: with neither, the start stops. A `/v1` at the end, as many examples write the address, is dropped.

The key is `apiKey`, or `VLLM_API_KEY` for the server at `VLLM_HOST`. A server that names its own `host` never gets `VLLM_API_KEY`: that key belongs to another server, so give this one its own.

```ts
const gpu = vllm({ name: "gpu-box" }); // VLLM_HOST, VLLM_API_KEY
const rented = vllm({ name: "rented", host: "https://my-pod.example", apiKey: process.env.RENTED_KEY });
```

A server started without `--api-key` needs none. The key never shows in the startup log, in the traces or in an error.

## Reasoning

Some models reason before they answer, and most of those let the request choose. `think` is that choice, and Mercury always sends it, as `enable_thinking`: models differ in what they do when nobody says (Qwen reasons, Gemma doesn't).

A few models call the switch by another name (`thinking` in Granite 3.2 and DeepSeek V3.1) and ignore `think`. For those, choose when you start the server:

```bash
--default-chat-template-kwargs '{"thinking": true}'
```

## Adapters

Training a whole model for one task gives a second model as large as the first. An adapter (LoRA is the usual kind) is the cheap way: the training leaves the model as it is and produces a small block of parameters to add to it, a few hundred megabytes at most. vLLM keeps one copy of the model and applies the adapter a request asks for, so one server answers for the model and for every adapter on it.

Give vLLM the adapters when it starts, each with a name of your choice. The container has to see their folders, so to the command above add a volume, before the image's name:

```bash
-v /home/me/adapters:/adapters
```

and the adapters after it, with the other options:

```bash
--enable-lora --max-lora-rank 32 \
--lora-modules titles=/adapters/titles queries=/adapters/queries
```

`--max-lora-rank` is the size the adapters were trained with (`r` in their `adapter_config.json`), the largest of them. In the app an adapter is a model like any other, by that name:

```ts
const gpu = vllm({ name: "gpu-box", capacity: 4 });

models: {
  turn: gpu.model("Qwen/Qwen3.8-27B-FP8"),
  background: gpu.model("titles", { think: false }),
},
```

It shares the server's queue with the model it's on, since the same card computes both. An adapter works only on the model it was trained on.

## The embedding model

One vLLM server holds one model, so the model that turns text into numbers for the memory needs a server of its own, on another port:

```bash
docker run --gpus all --ipc=host -p 8001:8000 vllm/vllm-openai:v0.35.0 \
  --model Qwen/Qwen3-Embedding-0.6B --gpu-memory-utilization 0.1
```

```ts
const embedder = vllm({ name: "embedder", host: "http://gpu.example:8001" });

models: { turn: main, embedding: embedder.embedding("Qwen/Qwen3-Embedding-0.6B") },
```

An embedding model is small, though, and Ollama does this job as well. If you already have one there, keep it.

## What the server can take

`capacity` is how many requests the server answers at the same time. The core uses it to decide when the work nobody waits on (titles, the memory's captures, the nightly review) may start: only when the answers leave a request free. Answers themselves always go.

vLLM accepts far more requests than it answers well. It computes up to `--max-num-seqs` of them together (hundreds, when it isn't said) and keeps the others waiting. `capacity` goes at or below that number, usually well below: requests computed together share the card, so each one slows down a little as others join, and they share the memory left for their conversations too: when that fills up, some wait or start over. The log it prints at the start says how many conversations as long as `--max-model-len` fit at once ("Maximum concurrency"). Start from there, or lower, and watch how fast the answers are with a few people writing: the right capacity is the last number at which they're still comfortable to read.

`backgroundSlots` is how much of that the background work may take. With `capacity: 4, backgroundSlots: 1`, three requests are always free for the people talking to the agent.

Two servers on the same card are two queues that don't know of each other, whether they're two vLLM or a vLLM and an Ollama. Give them capacities that the card can take together.

## What it tells the core

Besides building the models, the server answers what the core asks of it:

- the startup lines, `[server] gpu-box: vllm at http://gpu.example:8000, capacity 4 (1 for background work)` and `[model] turn Qwen/Qwen3.8-27B-FP8 on gpu-box: think on, temperature 0.6`;
- whether it can answer, for `/health`'s `modelsReachable`: its models are listed with the key it was given (`/v1/models`), and its engine isn't dead (`/health`);
- the context window a model is served with, for the REPL's context indicator, an adapter's being its model's;
- where a model's weights come from, which [the model bench](../../dev/model-bench) records with a run: the name a model is served with can be any;
- a model on the server's own OpenAI-style endpoint (`<host>/v1`), for SkillOpt in `mfw bench train`.

Its errors are the AI SDK's own, so a "too many requests" answer (`429`, from a proxy in front of the server: vLLM itself queues) makes the work nobody waits on pause for as long as it asks.

## Moving from Ollama

The same model on another server isn't quite the same model:

- **The weights.** Ollama serves its own compressed files (`Q4_K_M`), vLLM the ones on Hugging Face (`FP8` and others). They answer alike, never identically, and the less compressed ones take more memory.
- **The settings nobody wrote.** A temperature left out is Ollama's Modelfile's on one side and `generation_config.json`'s on the other. Write the ones you care about.
- **Tool calls and reasoning** are read by vLLM's parsers, chosen when the server starts. A wrong one shows up as tool calls printed in the answer.

So measure before you switch: with both declared in `bench/models.ts`, [the model bench](../../dev/model-bench) runs the same tasks on each and says whether the difference is beyond the noise.

Moving the **embedding** model is another matter. The numbers another model gives, or the same one from other weights, don't match the ones already in the vector index, and the memory stops finding what it holds. Keep the embedding model where it is, or empty the index and start it again.

## In production

- The server has to be reachable from inside the app's container, at the address its declaration names.
- **Don't put its port on the internet**, key or not. The key doesn't cover every path: some that reach the model or the engine ask for nothing ([vLLM's own list](https://docs.vllm.ai/en/latest/usage/security/)). Keep it on a private network, or behind a proxy that lets `/v1` through and nothing else (`/health` then counts for nothing, and the check goes by the models alone).
- A model the server doesn't serve fails the first turn that uses it, not the start: check the names against `/v1/models`.
- Pin the image to a version, as above: a model's parsers change between vLLM releases, and a new one is worth a run of the bench.
