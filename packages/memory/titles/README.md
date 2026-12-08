# Conversation titles

Gives each conversation of a [Mercury](https://github.com/lucabro81/mercury-fw) agent a title: after the first turn the person writes in a conversation, the model names it from that message and its answer, so a chat interface lists their conversations by name. It's one of the pieces of the agent's [memory](https://lucabro81.github.io/mercury-fw/concepts/memory/#the-archive-and-the-titles), and it moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/titles/).

## Contents

- [Adding it](#adding-it)
- [How a title is made](#how-a-title-is-made)
- [In production](#in-production)

## Adding it

`mfw create` puts it in every new app. By hand, `bun add @mercury-fw/titles` and declare it, with a conversation store, where the titles are kept next to the conversations:

```ts title="mercury.config.ts"
import { titles } from "@mercury-fw/titles";
import { qdrantConversations } from "@mercury-fw/store-qdrant";

export default defineMercuryConfig({
  plugins: [titles()],
  conversationStore: qdrantConversations(),
  // …
});
```

It needs the conversation store (`needs: ["conversationStore"]`, [Qdrant's](../../stores/store-qdrant) in a new app): an app declaring it without one doesn't start, and says why. It takes no options and gives the model nothing: no tool, no text. The titles show up wherever a channel lists conversations, such as the [HTTP channel](../../channels/channel-http)'s `GET /conversations`.

## How a title is made

After each turn the person wrote (`afterTurn`; not one the agent opened, nor the operator's in the terminal), a conversation with no title yet gets one: the background model (the app's `background` model, or its turn model) writes a few words in the person's language, as work nobody waits on (`ctx.job`, `titles:title` in the traces). The title is cut to 100 characters on one line.

A title the person chose (a channel's rename, `PATCH /conversation` over HTTP) is never replaced, not even one chosen while the model was writing. A model that can't be reached leaves the conversation without a title, with a line in the log, and the next turn tries again.

## In production

Nothing of its own: the titles live in the conversation store, so they're backed up with it (see [Qdrant's store](../../stores/store-qdrant#in-production)). Each title is a short call to the background model, queued behind the turns people are waiting on.
