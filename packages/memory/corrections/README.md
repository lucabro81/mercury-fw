# Tool corrections

What a [Mercury](https://github.com/lucabro81/mercury-fw) agent learns about using a tool: when a command fails and a later one for the same tool works in the same turn, the rule behind the fix, written down in the wiki for everyone. It's one of the pieces of the agent's [long-term memory](https://lucabro81.github.io/mercury-fw/concepts/memory/#the-long-term-memory), and it moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/corrections/).

## Contents

- [Adding it](#adding-it)
- [What it learns](#what-it-learns)
- [In production](#in-production)

## Adding it

`mfw create` puts it in every new app. By hand, `bun add @mercury-fw/corrections` and declare it with the [wiki](../wiki) the rules are written to, declared in `plugins` too:

```ts title="mercury.config.ts"
import { corrections } from "@mercury-fw/corrections";
import { wiki } from "@mercury-fw/wiki";

const teamWiki = wiki();

export default defineMercuryConfig({
  plugins: [teamWiki, corrections({ wiki: teamWiki })],
  vectorIndex: qdrantIndex(),
  models: { turn: main, embedding: ollamaEmbedding("nomic-embed-text") },
  // …
});
```

It needs the vector index and the embedding model (`needs: ["vectorIndex", "embedding"]`, [Qdrant's](../../stores/store-qdrant) index in a new app): an app declaring it without them doesn't start, and says why.

## What it learns

After each turn (`afterTurn`), it looks at the turn's tool calls: a call carrying a `command` that failed, followed by one for the same binary (the command's first word) that worked. With none, nothing happens and no model is called.

With one, as work nobody waits on (`corrections:correction` in the traces), the background model describes the correction as a topic (the flag or subcommand it's about, without the tool's name) and a one-sentence rule, or nothing when the second command wasn't a fix of the first. Each correction is kept in the vector index's `tool_corrections` space, and the wiki promotes the rule with most support among the last occurrences of that topic to `curated/standards/<tool>-<topic>.md`, where every person's model reads it.

Each correction is kept on its own: one the index can't take is logged and skipped, and the turn's others go on. The log says what the wiki decided; a correction the wiki couldn't take stays in the index.

## In production

Nothing of its own: the corrections live in the vector index and the rules in the wiki's vault, so they're backed up with them (see [Qdrant's store](../../stores/store-qdrant#in-production) and [the wiki](../wiki#in-production)). Each correction is a call to the background model, queued behind the turns people are waiting on.
