# Conversation window

Keeps each conversation of a [Mercury](https://github.com/lucabro81/mercury-fw) agent for the model: the recent messages it reads on every answer, a summary of the older ones once they grow too long, and a conversation the person reopens brought back from the archive. It's the [conversation](https://lucabro81.github.io/mercury-fw/concepts/memory/#the-conversation) of the agent's memory, and it moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/conversation-window/).

## Contents

- [Adding it](#adding-it)
- [Reopening a conversation](#reopening-a-conversation)
- [Building another strategy on it](#building-another-strategy-on-it)
- [In production](#in-production)

## Adding it

The `conversational` template has it, with `reopen: false` (it has no conversation store), and so do `complete` and the templates built on it, reading the memory's summaries; their `-context-files` variants have [context-files](../context-files) in its place. By hand, `bun add @mercury-fw/conversation-window` and name it as a context profile's conversation:

```ts title="mercury.config.ts"
import { conversationWindow } from "@mercury-fw/conversation-window";

const conversation = conversationWindow();

export default defineMercuryConfig({
  plugins: [conversation],
  context: { profiles: { default: { conversation, layers: [], budget: { maxChars: 8000 } } } },
  // …
});
```

A context profile names it as its `conversation`, the same object as in `plugins`. A profile that names none keeps no conversation, and the model reads each message alone. [Context files](../context-files) is another way to keep it, in the same place.

| Option | |
|---|---|
| `maxChars` | How many characters of messages a window holds before it shortens what came before the person's last message, 60000 when left out. A whole number above 0; anything else stops the app at startup. |
| `overflow` | How it shortens: `"summarize"` (the default) has the turn's model write a summary of the older messages, which the person waits for; `"truncate"` drops the oldest ones until the window fits, at no cost. |
| `reopen` | `{ maxChars }`: how many characters of a reopened conversation come back when the channel sets no budget of its own, half of `maxChars` when left out, `0` for nothing. `false` never reads the archive, and then the plugin doesn't need the app's conversation store. |
| `earlier` | What reads the summaries of a reopened conversation's older part (`{ summariesOf({ person, sessionKey }) }`, oldest first): the long-term memory, `memory()` from `@mercury-fw/memory`, which writes them. Without it, a reopened conversation gets back its newest messages only. |

Each time the window shortens, it tells Mercury how (`CompressionReport`), and the traces record it as `history.compressed`. A summary that fails leaves the window as it was and the turn goes on; the next message tries again.

It also gives the model `recall_tool_calls`: the calls it made earlier in this conversation and what they returned, newest first, from the core's log of the recent tool calls (`ctx.toolLog`, the person's and this conversation's only). The window keeps of each call only what it ran and how it went, so this is how the model quotes a result instead of guessing it. The tool's status line is under the `conversation-window.status.recall` key.

## Reopening a conversation

A conversation comes back only on a channel that reopens it (the HTTP surface), only for a person someone vouched for, and only from the conversation store (`needs: ["conversationStore"]`, unless `reopen` is `false`): its newest messages word for word, within the budget, the person's ones stamped with when they were written in the turn's time zone, as the model read them live. None of it is captured again by the memory. An archive that can't be read leaves the conversation to start empty, with a line in the log. An app that declares no conversation store doesn't start with the default options (use `reopen: false`), and a store that couldn't start at all leaves the plugin out: the model then reads each message alone.

## Building another strategy on it

A plugin keeping conversations its own way can reuse the pieces this one is made of, exported for that: `createWindow` (the window, with `messageChars`, how much of it a message takes), `createSummarizer`, `readTail`, `resumeConversation` and `resumeBudget` (reopening a conversation from the archive) and `createRecallToolCalls` with `RECALL_PROMPT_FRAGMENT`. `@mercury-fw/context-files` is built on them.

## In production

- **It reads the conversation store** to reopen conversations (unless `reopen: false`), so the store has to be declared and running: see [Qdrant's store](../../stores/store-qdrant#in-production).
- **`overflow: "summarize"`** makes the person wait for a summary each time a long conversation shortens, on the turn's model; `"truncate"` costs nothing but drops the oldest messages.
- Nothing of its own to back up: the open conversations live in the agent's memory while they're open, and the archive keeps them for good.
