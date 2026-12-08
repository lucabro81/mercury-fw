---
title: The mfw CLI
description: Every command of mfw, Mercury's CLI (its command-line tool), with what it runs underneath.
sidebar:
  order: 2
---

`mfw`, Mercury's CLI, creates an app, then runs it. Every command except `create` and `upgrade` works from inside
an app (its folder or any folder under it) and wraps the `docker compose` calls that app needs, so you don't have to
remember them; each section says which calls those are.

Every app has its own copy of `mfw`, at the app's framework version: run it with `bunx mfw`. You can also install it
globally, once, and type `mfw` anywhere:

```bash
bun add -g @mercury-fw/cli
```

Inside an app, a global `mfw` of another version hands the command over to the app's own, `--version` and `--help`
included, so the commands always match the app's framework. It says so in one line naming both versions
(`mfw 0.53.2: running the app's 0.58.0`): that's how `mfw --version` inside an app shows the global one is behind, and
`mfw upgrade` is due. `mfw --help` lists every command, and `--help` after any of them describes it.

Some commands aren't `mfw`'s own: a package of the app brings them, and the app has them exactly when it has that
package. `mfw vault` comes with the wiki, `mfw qdrant` with the Qdrant store, `mfw google-chat` with the Google Chat
channel, `mfw auth-static` with the static auth provider. [Commands from the app's packages](#commands-from-the-apps-packages) says how.

## Create and update

### `mfw create <folder>`

Writes a new app into `<folder>`, which must be missing or empty. Without flags it asks the app's name, what the agent is for (a
[starter](../../getting-started/starters/), or nothing), the assistant's name and role, which channels, tool plugins, auth provider and directory to include, and a git remote.
Then it runs `bun install` and makes a git repository with a first commit (nothing is pushed). The app comes with
an `AGENTS.md` and the `mercury-plugin` skill, for a coding assistant working on it.
`bun create mercury-agent <folder>` runs the same command.

| Flag | |
|---|---|
| `--name <name>` | The app's name. |
| `--assistant-name <name>` | The assistant's name (default `Mercury`). |
| `--role <text>` | Completes "You are <name>, …" (default `an internal assistant`). |
| `--channels <ids>` | Comma-separated: `google-chat`, `http`. |
| `--plugins <ids>` | Comma-separated: `jira`, `bitbucket`, `atlassian-admin`, `zitadel`, `web-search`, `confluence`. |
| `--auth <id>` | The HTTP channel's auth provider, `oidc` or `static`. Required with `http`. |
| `--directory <id>` | The user directory, `static` or `zitadel`. |
| `--starter <id>` | An agent set up for a task: `knowledge-base`, `jira-assistant`, `web-researcher` (see [Starters](../../getting-started/starters/)). `--plugins` and `--role` win over it; a `--plugins` list without the starter's plugins is refused. |
| `--local-packages <folder>` | Installs packages packed in `<folder>` instead of the registry's, to try unreleased ones. |
| `--git-remote <url>` | The repository's `origin`. |
| `--no-install` | Skip `bun install`. |
| `--no-git` | Skip the repository. |
| `-y`, `--yes` | No questions: the flags, and the defaults for the rest. |

```bash
mfw create my-agent --assistant-name Hermes --channels http --auth static --plugins web-search --yes
```

The framework packages get the CLI's own version; each plugin, channel or auth provider gets its latest version.

The app's `package.json` declares `plugins/*` as workspaces, the place for the app's own plugins (each a package in
`plugins/<name>`, which the image copies before installing), and a `test` script (`bun test`, the plugins' tests
included); the workspaces make Bun install with its isolated linker, and the Dockerfile's PATH step follows the links it makes.

### `mfw upgrade`

Installs the latest `mfw` globally when it's newer than the one running. It touches only the global `mfw`: an
app's framework, its own `mfw` included, moves with `bun update` inside the app.

## Run the app

### `mfw start [--no-cache]`

Builds the image and starts the app and Qdrant in the background (`docker compose up -d --build`). Only what changed
is rebuilt, and a container is recreated only if its image or settings changed, so it's also the command to run
after changing a dependency, the Dockerfile or `.env`. `--no-cache` rebuilds everything, which is what fetches a new
release of a plugin's command-line tool.

### `mfw stop`

Stops the app and Qdrant and removes their containers (`docker compose down`). The volumes stay: memory, wiki, the
agent's own state and logins are there at the next start.

### `mfw restart [--no-cache]`

Like `start`, but recreates the containers even when nothing changed (`--force-recreate`), for a process that got
stuck.

### `mfw logs [service]`

Follows the logs of every service, or of one (`mercury` or `qdrant`) (`docker compose logs -f`). `Ctrl+C` stops
following; the app keeps running.

### `mfw repl`

Opens a conversation with the agent in the terminal, in a one-off container (`docker compose run --rm mercury bun
run repl`). It has no user identity, so nothing you try there lands in anyone's memory. `Ctrl+D` ends it.

### `mfw shell`

Opens a shell in the app's container, the running one if the app is up. The plugins' command-line tools are on the
`PATH` there with their logins, so it's where you check a command works before blaming the model.

## Memory and wiki

### `mfw vault <command>`

Reads and writes the wiki, which lives on a Docker volume, in a one-off container. Paths are relative to the wiki,
`curated/` included. It's the wiki plugin's own command (`@mercury-fw/wiki` declares it, and an app made with
`mfw create` has the wiki), and it finds the wiki through `WIKI_VAULT_PATH`.

| Command | |
|---|---|
| `list` | Every note. |
| `read <path>` | One note. |
| `grep <pattern>` | Every line matching a regular expression (case ignored), as `path:line:text`. |
| `write-curated <path> [--author NAME]` | Writes a note in the common area, the body read from stdin. |
| `write-raw <path>` | Writes raw material for the nightly review to sort, the body read from stdin. Over 64 KiB it's refused. |
| `review list` | What the nightly review left for a person to decide, one entry per line. |
| `review show <id>` | One entry: which note, why, and the text proposed in its place. |
| `review accept <id>` | Applies the entry: the note gets the proposed text (a learned standard is deleted instead). |
| `review reject <id>` | Closes the entry and keeps the note as it is. |
| `lock <path>` / `unlock <path>` | Locks a document of the common area, so only people change it, or unlocks it. |

[The wiki](../../concepts/memory/#the-wiki) explains review entries and locks.

```bash
mfw vault grep "story points"
cat note.md | mfw vault write-curated curated/standards/new-note.md --author luca
mfw vault review list
mfw vault lock curated/policy.md
```

### `mfw qdrant list` and `mfw qdrant read <collection> [--limit N]`

Lists the collections on Qdrant (the long-term memory's and the conversation store's) with their size, and prints a
collection's entries, newest first where it can (20 by default). Both only read. It's the Qdrant store's own command
(`@mercury-fw/store-qdrant`), so another store would bring its own.

### `mfw reset <memory|wiki|data>`

Deletes for good the long-term memory (every collection on Qdrant), the whole wiki, or the agent's own state (`data`:
the linked accounts, the profiles, the confirmation notes, the plugins' data, the traces). Each lives on a volume of its own, and the others
stay. It asks you to type the app's name first; anything else deletes nothing. Then it removes the volume and starts
the service again on an empty one. An app whose compose file has no `mercury-data` volume yet gets an error for
`data`, before any question.

## People and logins

### `mfw identity links`, `link`, `unlink`

Lists, makes and undoes the links that make several accounts one person (one memory, one private area, the same
roles). Identities are written `<provider>:<id>`. The running agent applies a change within five minutes.

```bash
mfw identity link google-chat:users/123 oidc:3123
```

### `mfw credentials setup|check|reset <plugin>`

For a plugin whose command-line tool keeps its login in a folder under the home. `setup` runs the tool's own login
in a one-off container, on your terminal, and keeps what it writes on a volume, so it survives redeploys; it's the
identity the agent itself runs as (people log in on their own, through the agent). `check` runs the tool's check and
exits with its code. `reset` logs out the agent's identity, or one person with `--user <key>`.

```bash
mfw credentials setup @mercury-fw/plugin-jira
```

### `mfw google-chat set-key <key-file> [--subscription <name>]`

Writes the Google Chat channel's credentials into `.env` from a service account's JSON key, without printing the
key. It's the channel's own command, from `@mercury-fw/channel-google-chat` 0.14.0 on, and it runs on your machine.
The [Google Chat page](../../plugins/channel-google-chat/) covers the whole setup.

### `mfw auth-static new-token <id> [--display-name <name>]`

Makes a token for a caller of the HTTP channel, usually a service in front of the agent, and prints it once with the
line to add to `AUTH_STATIC_TOKENS` in `.env`, which holds the token's SHA-256 rather than the token. It writes
nothing. It's the static auth provider's own command (`@mercury-fw/auth-static`), and it runs on your machine. The
[static auth page](../../plugins/auth-static/) has the rest.

## Develop and test

### `mfw plugin create <kind> <name>`

Writes a plugin of the app's own under `plugins/<name>`: a working package of `<kind>` with its tests and a README
to start from, written against the app's framework. It adds the package to the app's `package.json`, declares it in
`mercury.config.ts` when the place is clear (otherwise it prints the two lines to add), then runs `bun install`.
`mfw plugin create --help` lists the kinds: `tool`, `cli`, `memory`, `context-strategy`, `channel`, `auth`,
`directory`, `trace-sink`, `vector-index`, `conversation-store`. A `cli` plugin also takes the program it runs:
`--cli-binary`, `--cli-repo` (the GitHub repository releasing it) and `--cli-version`.

```bash
bunx mfw plugin create tool guest-wifi
```

### `mfw agent-files`

Writes `AGENTS.md` and the `mercury-plugin` skill (`.claude/skills/`, `.agents/skills/`) into an app made before
`mfw create` wrote them, keeping any file already there. See
[Writing a plugin](../../concepts/writing-plugins/#with-a-coding-assistant).

### `mfw local-packages <folder>` / `--off`

Makes the app install `@mercury-fw/*` packages from local tarballs (the files `bun pm pack` writes) instead of the
registry, to try a change before it's published. `--off` goes back to the registry.

### `mfw e2e [tests...] [--repeat N]`

Runs end-to-end tests against the app's real model: each test sends messages to the agent and checks which tools it
called, with what, and what it answered. The results depend on the model and on the app's data, so these tests
belong on your machine, not in CI.

```ts title="e2e/wifi.e2e.ts"
import { e2e } from "@mercury-fw/cli/e2e";

export default e2e({
  plugins: [],
  channels: [],
  cases: [
    {
      name: "answers with the guest Wi-Fi",
      turns: ["How do I get on the guest Wi-Fi?"],
      repeat: 3,
      check: (run, expect) => {
        expect.callCount({ min: 1, max: 2 });
        expect.answer(/Office-Guest/);
      },
    },
  ],
});
```

## Commands from the app's packages

A package declares its commands in its own `package.json`, under `mercury.commands`: each a name, the script that
runs it, the line `mfw --help` prints, and where it runs. `mfw` reads them from the app's dependencies and
devDependencies, the app's own plugins under `plugins/` included, and lists them in `mfw --help` in a section of their
own, each with its package.

- A `container` command runs in a one-off container of the app (`docker compose run --rm -T mercury bun
  node_modules/<package>/<script> …`), where the app's volumes and services are.
- A `host` command runs on your machine with Bun, from the folder you ran `mfw` in, with the app's folder in
  `MFW_APP_DIR`.
- Whatever you type after the name reaches the script untouched, and `--help` is the script's: `mfw` always asks for
  it on your machine, so it never starts a container.

When a package declares something `mfw` can't use (a malformed declaration, a name of `mfw`'s own commands, the same
name from two packages, a `container` command from a devDependency, which the app's image doesn't install), `mfw`
runs nothing in that app and lists every problem. Writing one for your plugin is in
[Writing a plugin](../../concepts/writing-plugins/#a-command-for-mfw).
