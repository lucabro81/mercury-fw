# Qdrant store

[Qdrant](https://qdrant.tech) as the vector index and the conversation store of a [Mercury](https://github.com/lucabro81/mercury-fw) agent. The **vector index** is where its memory is found by meaning: the summaries of past conversations, what the agent learned about each person, the corrections to how a tool is used, and the search through past messages behind `recall_verbatim`. The **conversation store** is where every conversation is kept word for word, with its title, to reopen and list it. Qdrant runs as a service next to the app. The package moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/store-qdrant/).

## Contents

- [Adding it](#adding-it)
- [The collections](#the-collections)
- [Commands](#commands)
- [In production](#in-production)

## Adding it

The `complete` template has it, and so do the templates built on it, with a `qdrant` service and its volume in `docker-compose.yml`. By hand, `bun add @mercury-fw/store-qdrant` and declare the two:

```ts title="mercury.config.ts"
import { qdrantConversations, qdrantIndex } from "@mercury-fw/store-qdrant";

vectorIndex: qdrantIndex(),
conversationStore: qdrantConversations(),
```

Either one works without the other. Without a `vectorIndex` the agent keeps no long-term memory: [the memory](../../memory/memory) and [the corrections](../../memory/corrections), which need it, can't be declared. Without a `conversationStore` it archives nothing: no conversation to reopen or list, no [titles](../../memory/titles).

Qdrant itself goes in `docker-compose.yml`, with `qdrant` in the `mercury` service's `depends_on`:

```yaml
  qdrant:
    image: qdrant/qdrant:v1
    volumes:
      - qdrant-data:/qdrant/storage
```

and `qdrant-data:` under `volumes:`. `QDRANT_URL` says where it answers, `http://qdrant:6333` for that service.

Building either doesn't reach Qdrant: if Qdrant isn't answering when the agent starts, the agent starts anyway, without memory, and the memory comes on once Qdrant answers.

## The collections

Each kind of memory is a space, and each space is the Qdrant collection of the same name: `episodic_memory`, `semantic_facts`, `tool_corrections`, `verbatim_archive`. An app that gave a collection another name with the variables older versions read (`QDRANT_EPISODIC_COLLECTION`, `QDRANT_SEMANTIC_FACTS_COLLECTION`, `QDRANT_TOOL_CORRECTIONS_COLLECTION`, `QDRANT_VERBATIM_COLLECTION`) keeps it. The core creates the collections it needs at startup, as long as the embedding model's vectors are; nothing needs creating by hand.

The conversation store keeps the messages in `conversation_messages` (`QDRANT_MESSAGES_COLLECTION`) and the titles in `conversation_titles` (`QDRANT_TITLES_COLLECTION`), each point with a placeholder vector: nothing searches them by meaning. An agent from before the store kept its messages in `verbatim_archive`: on start, the store copies them into `conversation_messages` (same ids, nothing embedded again) and marks the copy done only once all of them are in, so a copy that stopped halfway starts again and a finished one is never done again. `verbatim_archive` stays, the index's space the messages are searched in.

## Commands

`mfw qdrant` reads what Qdrant holds, in a one-off container that reaches Qdrant the way the app does. Both subcommands only read. It's this package's own command (`mercury.commands` in its `package.json`), so an app has it exactly when it has the package.

`mfw qdrant list` lists the collections (the memory's, the conversations', any other) with how many points each holds:

```bash
mfw qdrant list
```

```text
conversation_messages  113 points
conversation_titles  4 points
episodic_memory  25 points
semantic_facts  20 points
tool_corrections  37 points
verbatim_archive  112 points
```

`mfw qdrant read <collection> [--limit N]` prints a collection's points, each as its id followed by one line per payload field. Newest first where the collection has a timestamp index (the episodic memory, the conversation messages and the verbatim archive do; `conversation_messages` also holds one point with no person, marking the copy of an older archive done); in Qdrant's own order otherwise, and it says so. `--limit` defaults to 20.

```bash
mfw qdrant read episodic_memory
mfw qdrant read semantic_facts --limit 5
```

To delete the memory for good there's `mfw reset memory`, one of `mfw`'s own commands.

## In production

- **The volume** (`qdrant-data`) holds the whole memory and every conversation word for word: back it up, and treat the backups like any other personal data.
- **Don't publish Qdrant's port**: only the app talks to it, on the compose network, and it has no authentication of its own in this setup.
- **Memory size.** Qdrant keeps its indexes in memory, so give the host room for it as the collections grow (`mfw qdrant list` says how many points each holds).
- **The embedding model** has to stay the same: the vectors in the index come from it, and another model's vectors don't fit the collections already made.
