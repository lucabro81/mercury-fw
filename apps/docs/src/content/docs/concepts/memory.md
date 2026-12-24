---
title: Memory
description: What the agent remembers, where it keeps it, and what happens to a long conversation.
sidebar:
  order: 6
---

A language model remembers nothing between one answer and the next. Every time it answers, it gets the whole
conversation again as text and reads it from scratch, and that text has a size limit (the model's **context
window**). So remembering is the app's job: each kind of memory is a plugin the app declares, and an app made from the
`complete` [template](../../getting-started/templates/) declares all of them. Leave one out and the agent does without what it does.

## The conversation

The **history** is the conversation as the model gets it, and it lives in the process's memory while the
conversation is active. A plugin keeps it: `@mercury-fw/conversation-window`, which an app from the `conversational` or `complete`
template declares and names in its `default` [context profile](../context/):

```ts title="mercury.config.ts"
import { conversationWindow } from "@mercury-fw/conversation-window";
import { wiki } from "@mercury-fw/wiki";
import { archive } from "@mercury-fw/archive";
import { titles } from "@mercury-fw/titles";
import { profile } from "@mercury-fw/profile";
import { memory } from "@mercury-fw/memory";
import { corrections } from "@mercury-fw/corrections";

const teamWiki = wiki({ review: { dreaming: {} } });
const longTermMemory = memory({ wiki: teamWiki });
const conversation = conversationWindow({ earlier: longTermMemory });

export default defineMercuryConfig({
  plugins: [conversation, teamWiki, longTermMemory, archive(), titles(), profile(), corrections({ wiki: teamWiki })],
  context: { profiles: { default: { conversation, layers: [teamWiki, longTermMemory], budget: { maxChars: 8000 } } } },
  // …
});
```

Without one, the agent keeps no history at all: the model reads each message alone, which suits an agent that only
answers one-off questions.

Besides what was said, it keeps the tools the model called for each answer: what each call ran and how it went, not
what came back. On later turns the model sees it looked things up, and runs the tool again when it needs the data.
The same goes for a [skill](../plugins/#skills) it read: the skill's text isn't kept, and the model is told to read it again before using
the plugin's tools.

When it grows past 60,000 characters, the window replaces its older part with a **summary** the model writes, and
the conversation goes on from the summary plus the recent messages. The person's last message is never part of it:
it's the question the model is about to answer.

After 30 minutes of silence (`SESSION_IDLE_TIMEOUT_MS`), Mercury frees the history. What happens next depends on
the channel: on Google Chat the next message starts a new conversation, with a recap of the last one as background (see [The long-term memory](#the-long-term-memory));
over HTTP the window rebuilds the conversation from the archive when the person writes again, as if no time had
passed: its newest messages word for word, and, when it was given something to read them with (`earlier`), the
summaries of what came before them.

The window takes these options:

| Option | |
|---|---|
| `maxChars` | How many characters of messages it holds before it shortens what came before (default 60000). |
| `overflow` | How it shortens: `"summarize"` (the default) has the model write a summary, which the person waits for; `"truncate"` drops the oldest messages, which costs nothing and forgets them. |
| `reopen` | `{ maxChars }`, how many characters of a reopened conversation come back when the channel sets no budget of its own (default half of `maxChars`, `0` for nothing); `false` never reads the archive, and the window then doesn't need a conversation store. |
| `earlier` | What reads the summaries of a reopened conversation's older part. Without it, only the newest messages come back. |

Reopening reads the app's conversation store, so the window needs one (`needs: ["conversationStore"]`) unless
`reopen` is `false`: an app that declares none doesn't start, and says why. A store that can't be reached while the
agent runs only means a reopened conversation starts empty; a store that couldn't start at all (a setting missing)
leaves the window out, and the log says so: the model then reads each message alone.

It also gives the model `recall_tool_calls`: what it ran earlier in the conversation and what came back, from the
log of the recent tool calls, so it quotes them instead of guessing.

## Context strategies

The plugin keeping the conversation decides what the model reads of it: how much of the conversation, what's left
of a long tool output, what the model sees of a call made several messages ago. That choice is the **context
strategy**, and a profile has exactly one, the plugin it names as its `conversation`. The window above is the
default, and the one the `conversational` and `complete` templates declare. Mercury ships a second one,
`@mercury-fw/context-files`, which keeps part of the conversation in **files** instead of in front of the model, and
gives the model two tools to read them in pieces when it needs them; the `-context-files`
[templates](../../getting-started/templates/) declare it in the window's place.

What goes to a file:

- a tool output longer than 4,000 characters (a whole web page, a long list of issues): the model gets its first
  lines and a reference to the file, and reads the rest if the question needs it. In later messages the call still
  points at its file, so the model can go back to the data instead of running the tool again;
- the older messages, once the conversation grows past its size: they're moved to a file as they are, never
  summarized, and the last few exchanges always stay in front of the model;
- if you ask for it (`layers: true`), the session [layers](../context/#layers), such as the wiki's index: the system
  prompt keeps one line for each.

In front of every message the model reads the list of the conversation's files, one line each saying what it holds,
and a short paragraph of its instructions tells it to open a file instead of guessing what's in it.

Switching is one line: name `contextFiles()` where the profile named `conversationWindow()`, in `plugins` too.

```ts title="mercury.config.ts"
import { contextFiles } from "@mercury-fw/context-files";

const conversation = contextFiles({ earlier: longTermMemory });
```

Which one suits an agent depends on what its tools return and how people use it. Files keep what the model reads
small when tools return a lot and the next questions are about a piece of it ("and the third one?"): the model reads
that piece and nothing else. They cost more when every answer needs the whole content, since the model then reads
it from the file in several steps, and they ask the model to use its tools well, which a small model doesn't always
do. A strategy is chosen per profile in the config, up front, and changes only with the config and a restart: to
see which works better for your agent, run the same conversations under both. The plugin's options, and where it keeps
the files and for how long, are in [its README](https://github.com/lucabro81/mercury-fw/tree/main/packages/memory/context-files#readme).

## The archive and the titles

Every message is also kept word for word in an **archive**, by another plugin, `@mercury-fw/archive` (`archive()`):
a chat interface shows it when it reopens a conversation, and the model can search it when it needs an exact quote.
With each answer the archive also keeps what the person saw while it was being written: the model's reasoning, the
tools it used, the confirmations it asked for and how the person answered them. That part is only for the
interface: the model never reads it back. A turn that failed leaves nothing, and neither do the turns typed in the
terminal (`mfw repl`).

Next to the archive, `@mercury-fw/titles` (`titles()`) gives each conversation a **title**: after the first message
the person writes, the model names the conversation from that message and its answer, and the person can rename it
from a chat interface. A title the person chose is never replaced.

Both write to the app's conversation store (see [Where it's kept](#where-its-kept)), so both need one
(`needs: ["conversationStore"]`): an app that declares them without a store doesn't start, and says why. An app with
a store and no plugin using it starts with a line in the log saying the store stays empty. Both write what the core
hands every plugin once a turn is over (`onTurnRecord`, see
[What a plugin can use](../../your-plugins/primitives/)), so a plugin of your own can keep the conversation somewhere else.

## What each person said about themselves

`@mercury-fw/profile` (`profile()`) gives the model three tools to save what a person tells it about themselves: how
they want to be called (`set_preferred_name`), the time zone they're in (`set_time_zone`) and the language they want
(`set_preferred_language`, only when the app ships more than one). Mercury keeps them in its data folder, out of the
wiki, and reads them back on every turn: the name in the model's instructions, the time zone on the stamp of each
message, the language in the answers and in Mercury's own texts. A chat interface can save the time zone too.
Without the plugin nothing changes them but a chat interface's settings, and an agent speaking first to someone it
doesn't know still asks their name, without saving it.

## The wiki

The **wiki** is a folder of Markdown notes the agent reads and writes, kept as a git repository on a Docker volume.
It has a common area (`curated/`) everyone reads, where only people put things, and an area for each person, where
the agent writes the notes it takes for them. A note moves from a person's area to the common one only when they
confirm it, with a token like any [irreversible action](../confirmations/).

A plugin keeps it too: `@mercury-fw/wiki`, which an app from the `complete` [template](../../getting-started/templates/) declares, in `plugins` for its tools
and in the `default` profile's `layers` for its index, which the model reads at the start of each conversation (the
example above). The vault is where `WIKI_VAULT_PATH` says, unless `wiki({ vaultPath })` says otherwise.

| Option | |
|---|---|
| `vaultPath` | Where the vault lives; `WIKI_VAULT_PATH` when left out. With neither, the app doesn't start. |
| `review` | When the nightly review runs, `{ at: "HH:MM", timeZone }` (the instance's time zone when left out); every day at `"03:00"` by default, `false` for none. `dreaming: {}` adds the [dreaming](#dreaming) pass at the end of it (`dreaming: { k: 3 }` to say how many conversations decide; off when left out, on in a new app). |
| `locked` | Folders of the common area, as patterns (`["curated/confluence/**"]`), that only people change. |

### The nightly review

Every night the review goes through the wiki on the model, in three passes, one after the other:

| Pass | What it reads | What it changes |
|---|---|---|
| sorting | `raw/`, the material people pasted in, and the common area | merges each piece into a document of the common area, or makes a new one, or throws it away; then deletes it from `raw/` |
| index | the common area and its index | adds a line to the index for every document that has none |
| contradictions | the common area | fixes documents that contradict each other, adds links between related ones |

It never reads a person's own area. Every document it writes is signed `author: mercury-review`, so you can tell what
the model wrote from what a person wrote.

A piece in `raw/` is a Markdown file of at most 64 KiB. A larger one stays where it is, and the log says so.

### Locked notes

Some notes shouldn't be changed by the model at all: a policy, or a folder copied from your official documentation,
where a fix belongs in the source. Those are **locked**:

- a document of the common area is locked with `mfw vault lock`, or by the `locked` option for whole folders;
- a person's own note is locked when they ask the agent to.

The nightly review never changes a locked note. When one looks wrong to it, it leaves a **review entry** instead: a
note in the wiki's `review/` folder, which the model never reads, saying what's wrong and what it would write in its
place. A person reads them with `mfw vault review list`, then accepts one (the note gets the new text) or rejects it
(the note stays as it is).

### Dreaming

The review keeps the wiki tidy, but it never asks whether a note is **true**. In a conversation the agent takes
whatever it finds in the wiki as right. Dreaming is a last pass of the nightly review that checks the notes against
what happened when they were used: if someone corrected the agent right after it read a note, or a command the note
suggests failed, the note is probably wrong.

It looks only at the notes the agent opened since the night before (a note nobody opened has nothing new to be
checked against), plus whatever the review just wrote from `raw/`. For each one:

| Note | What can happen |
|---|---|
| a person's own note | the model rewrites it when one of that person's conversations contradicts it |
| a document of the common area | the model marks it **contested** when a conversation contradicts it, or when it says something plainly false about the world, and leaves a review entry with the text it would put instead; a person decides |
| a rule the agent learned about a tool | the code, not the model, marks it contested once the tool failed after it in three conversations |

A note that held up in three conversations becomes **verified**. Contested notes stay readable: the agent says,
when it uses one, that it may be wrong. A person decides each contested note with `mfw vault review`, and after
that only three new conversations against it contest it again. Locked notes are never checked.

To read the conversations, the wiki needs the app's conversation store, which the `complete` template has. That template has
dreaming on; it's not always worth it, though:

| Situation | Why to leave it off |
|---|---|
| the wiki is a copy of your official documentation | a wrong note gets fixed in the source, so review entries are only noise (or lock the copied folders) |
| a small team with someone looking after the notes | people notice by themselves, and review entries are extra work |
| little GPU, nights already busy | every note checked is at least one call to the model |
| privacy or internal rules | for a common note, the model reads several people's conversations together |
| a small model | it may contest notes that are right, and rewrite a person's notes worse than they were |

To turn it off, write `wiki({ review: { dreaming: false } })`, or just `wiki()`.

`mfw vault` reads and writes the wiki from your terminal.

## The long-term memory

`@mercury-fw/memory` (`memory()`) remembers each person across conversations. Every few messages of theirs in a
conversation, counting the answers too (`captureEvery`, 6 by default: three exchanges), and when a conversation
closes, the model writes a short summary of what was said,
asked and decided (never the data a tool returned, which goes stale), and finds the facts about the person that are
likely to stay true (their team, their role, the tools they use). Both go to the app's **vector index**, `vectorIndex`
in its config: Qdrant, in an app from the `complete` [template](../../getting-started/templates/). Finding things there by meaning is what the **embedding
model** is for: it turns text into numbers that are close when the meaning is close. Nothing typed in the terminal is
remembered.

What the memory gives back:

- **the last conversation**, at the start of a new one: its summaries and the facts it reinforced, as background the
  model doesn't take for current. The app lists the memory among a profile's `layers` for that. A conversation a chat
  interface reopens gets none of it: a new one there is a fresh start;
- **`recall_verbatim`**, a tool the model calls to find what was said in earlier conversations and quote it. Every
  message a turn leaves is indexed for it;
- **what came before in a reopened conversation**: `conversationWindow({ earlier })` reads the summaries the memory
  wrote of it, so a conversation brought back from the archive keeps its older part too.

With a wiki (`memory({ wiki })`), a fact found often enough becomes a note in the person's area, `inferred/`, which
their wiki tools read, and the last conversation's facts come from there. Which value becomes the note is decided by
counting, never by the model: the one found most often in its last three occurrences, and only when it has more
support than the note already there.

`@mercury-fw/corrections` (`corrections({ wiki })`) learns how to use a tool: when a command fails and a later one
for the same tool works in the same turn, the model describes the rule, and the wiki writes the one with most support
to `curated/standards/<tool>-<topic>.md`, which everyone reads. A summary or a correction that can't be kept is
written in the log and doesn't stop the others; the messages of a summary that failed wait for the next one, except
when the conversation has closed, where they're tried once more and then dropped.

All this work (the summaries, the facts, the corrections, the title, the index of the messages) waits for the model's
server to be free: it never makes someone who's waiting for an answer wait longer (see
[Work nobody waits on](../../reference/config/#work-nobody-waits-on)). Both plugins need the vector index and the
embedding model (`needs: ["vectorIndex", "embedding"]`): an app declaring them without one doesn't start.

| `memory()` option | |
|---|---|
| `wiki` | The wiki the facts are promoted to and read back from; without one they stay in the index. |
| `captureEvery` | How many new messages of a person in a conversation, theirs and the answers, make a summary; `SESSION_CAPTURE_MESSAGE_THRESHOLD`, else 6, when left out. |

`mfw qdrant` lists and reads what's stored.

## Where it's kept

Two kinds of storage hold the memory, each declared in the app's config:

| | Holds | Read by | Left out |
|---|---|---|---|
| The **conversation store** (`conversationStore`) | every message word for word (written by `archive()`), and each conversation's title (by `titles()`, or the person) | person and conversation, in time order: to reopen a conversation, to list them | nothing is archived: no conversation to reopen or list, no titles |
| The **vector index** (`vectorIndex`) | the summaries and facts (written by `memory()`), the corrections (by `corrections()`), and a copy of each message to search (by `memory()`) | meaning: the entries closest to what's asked | no long-term memory, nothing learned |

The store is the record: what's in it is what was said. The index holds what the memory found in it, made to find
things, and its answers are the closest matches, not exact ones: `memory()` indexes every message a turn leaves, the
same ones `archive()` writes. An app from the `complete` template declares Qdrant for both.

## When something is missing

Without a plugin keeping the conversation the model reads each message alone, without `memory()` or a vector index
there's no long-term memory at all, without a conversation store or `archive()` no archive; if either can't be reached, or the wiki is empty,
the agent still answers, it just remembers less.
