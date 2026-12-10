---
title: Templates
description: What mfw create starts an app from, the smallest app that answers up to one with the whole memory and agents set up for a task, and how to add packages to any of them.
sidebar:
  order: 1.5
---

A **template** is what `mfw create` starts an app from: the packages it's made of, decided for you, from the smallest
app that answers to one that remembers everyone it talks to. It's a starting point, not a cage: everything it writes
is the app's to change, and you can add packages to any template before the app is written.

## Picking one

`mfw create` asks which template first. Only `minimal` asks anything else: the app's name, the assistant's name and
role and the git remote, each with its default filled in, so Enter takes it. The other templates write their own.
Then it asks whether to add packages (No by default). From the command line:

```bash
bun create mercury-agent my-agent --template web-researcher
```

`--template` takes the template's id (`minimal` with `--yes` and no template), and `--role` still wins over a
template's role. `mfw create --help` lists the templates.

## The templates

| Template | What the app is | Its packages | Its settings |
|---|---|---|---|
| `minimal` | answers one request at a time and remembers nothing: a system in front of it calls it, a query generator say | the [HTTP channel](../../plugins/channel-http/) and [static tokens](../../plugins/auth-static/) | `AUTH_STATIC_TOKENS`, from `mfw auth-static new-token` |
| `conversational` | `minimal`, keeping the conversation going | `minimal`'s, and the [conversation window](../../plugins/conversation-window/), with nothing to store | as `minimal` |
| `complete` | people log in, and it remembers them, keeps a wiki and learns from its mistakes | the HTTP channel with [OpenID Connect](../../plugins/auth-oidc/), the whole [memory](../../concepts/memory/), [Qdrant](../../plugins/store-qdrant/) and the [traces](../../plugins/trace-jsonl/) | `OIDC_ISSUER`, `OIDC_AUDIENCE` |
| `knowledge-base` | `complete`, answering from the team's Confluence and wiki, naming the pages it used | `complete`'s and [Confluence](../../plugins/plugin-confluence/) | the Confluence logins (below) |
| `jira-assistant` | `complete`, finding, reading and updating the team's Jira issues | `complete`'s and [Jira](../../plugins/plugin-jira/) | `JIRA_SITE_URL`, the Jira logins (below) |
| `web-researcher` | `complete`, searching the web and answering with its sources | `complete`'s and [web search](../../plugins/plugin-web-search/) | `SEARXNG_SECRET` |

`complete`, `knowledge-base`, `jira-assistant` and `web-researcher` also come with the conversation in files:
`complete-context-files`, `knowledge-base-context-files` and so on, the same app with
[context-files](../../plugins/context-files/) in place of the conversation window. Long tool outputs (a web page, a
list of issues) and the messages past the window's size go to files the model reads back when it needs them, instead of
sitting in front of it every turn, so pick one when the agent reads a lot. Everything else, settings and e2e test
included, is the base template's.

Every template has the HTTP channel: an agent nobody can reach isn't much use, and the terminal (`mfw repl`) is for
trying things out. Static tokens where a system sits in front, OpenID Connect from `complete` up, where the agent keeps
something for each person or acts as them. Until the auth is set up the channel doesn't start, and the log says why;
the rest of the agent runs.

Confluence and Jira act as the person who asks, so each needs two logins, set up once inside the app's container:

- `bunx mfw credentials setup @mercury-fw/plugin-confluence` (or `plugin-jira`): the Service Account the terminal
  runs as, which `mfw repl` and `mfw e2e` use;
- the same command with `--user-app`: the app people log in through. Each person then logs in from the link the agent
  sends them on the HTTP channel, which needs `HTTP_SURFACE_PUBLIC_URL`.

Each plugin's page says what the logins ask for. The web researcher needs none: its search runs in SearXNG, next to
the app.

## Adding packages

Say yes to "Add packages?" and you get the whole catalog, grouped as on [the packages' pages](../../plugins/), without
what the template already has. Space ticks a package, and the list keeps the app in one piece as you go:

- what a package needs comes along, ticked for you (memory needs a vector index, so Qdrant's store comes too), and
  goes again once nothing needs it, unless you ticked it yourself;
- a package another one needs can't be unticked, and the list says which one needs it;
- when something a package needs comes from several packages (the HTTP channel and its auth providers), none is
  ticked for you: the list shows what's missing on top, and Enter waits until you pick one;
- a capability one package already holds keeps the others out (one directory, one vector index, one conversation:
  the conversation window or context-files), except the auth providers, of which an app can have several.

From the command line, `--packages` adds them, what they need coming along, and nothing more is asked:

```bash
bun create mercury-agent my-agent --template conversational --packages plugin-jira,directory-static --yes
```

What a package needs and provides is what its page says, under **Needs**, **Works with** and **Provides**. After the
app is made, a package is added or removed by hand: its page has how.

## Checking it does the task

The templates set up for a task each write a test in the app's `e2e/`, named after them (a `-context-files` variant's
after its base). Once the app runs
(`bunx mfw start`) and its settings are in `.env`:

```bash
bunx mfw e2e e2e/web-researcher.e2e.ts
```

The test sends the agent a question its task should answer and checks what it did, over three runs:

- the knowledge base loads the Confluence skill and searches the pages;
- the Jira assistant searches the issues the way the Jira skill says;
- the web researcher searches the web and links its source. Reading a page on a site it hasn't read from before
  waits for your go, so asking to open the page counts too.

The tests name nothing of your own (no project, no page), so they pass as they are; add cases with what your
Confluence or Jira actually holds.

## From here

- [Your first plugin](../../your-plugins/local-plugin/) gives the agent a tool of its own.
- [Testing an agent](../../in-production/testing/) has the rest of `mfw e2e`.
