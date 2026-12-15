# @mercury-fw/cli

`mfw`, the command-line tool of [Mercury](https://github.com/lucabro81/mercury-fw): it creates an app, then runs it. Every command except `create` works from inside an app, meaning its folder or any folder under it (the one holding `mercury.config.ts`), and wraps the `docker compose` calls that app needs, so you don't have to remember them; each section below says which calls those are. Some commands aren't `mfw`'s own: a package of the app brings them (`mfw vault` comes with the wiki), and an app has them exactly when it has that package (see [Commands from the app's packages](#commands-from-the-apps-packages)). New commands get documented here as they're added.

On Mercury's documentation site: [the `mfw` reference](https://lucabro81.github.io/mercury-fw/reference/cli/).

## Contents

- [Getting it](#getting-it)
- [Usage](#usage)
  - [`mfw create <folder>`](#mfw-create-folder)
  - [`mfw start [--no-cache]`](#mfw-start---no-cache)
  - [`mfw stop`](#mfw-stop)
  - [`mfw restart [--no-cache]`](#mfw-restart---no-cache)
  - [`mfw logs [service]`](#mfw-logs-service)
  - [`mfw repl`](#mfw-repl)
  - [`mfw shell`](#mfw-shell)
  - [`mfw identity links`, `link`, `unlink`](#mfw-identity-links-link-unlink)
  - [`mfw reset <memory|wiki|data>`](#mfw-reset-memorywikidata)
  - [`mfw credentials setup <plugin>`](#mfw-credentials-setup-plugin)
  - [`mfw credentials check <plugin>`](#mfw-credentials-check-plugin)
  - [`mfw credentials reset <plugin> [--user <key>]`](#mfw-credentials-reset-plugin---user-key)
  - [`mfw local-packages <folder>` / `mfw local-packages --off`](#mfw-local-packages-folder--mfw-local-packages---off)
  - [`mfw e2e [tests...] [--repeat N]`](#mfw-e2e-tests---repeat-n)
  - [`mfw plugin create <kind> <name>`](#mfw-plugin-create-kind-name)
  - [`mfw agent-files`](#mfw-agent-files)
  - [`mfw upgrade`](#mfw-upgrade)
- [Commands from the app's packages](#commands-from-the-apps-packages)
- [Help](#help)

## Getting it

Install it once, globally, and `mfw` works from anywhere (Bun puts it in `~/.bun/bin`, which its installer adds to the `PATH`):

```bash
bun add -g @mercury-fw/cli
mfw create my-agent
```

`mfw upgrade` keeps it current. Every app also lists `@mercury-fw/cli` among its devDependencies, at the framework's version, and inside an app the global `mfw` hands its commands over to that one when the two differ, `mfw --version` and `mfw --help` included, so an app's commands always match the framework it runs, whatever version is installed globally. It says so in one line naming both versions (`mfw 0.53.2: running the app's 0.58.0`), so `mfw --version` inside an app tells you when the global one is behind and `mfw upgrade` is due. An app not installed yet (no `bun install`) runs on the global one.

Without a global install: `bun create mercury-agent my-agent` creates an app, and `bunx mfw <command>` runs the app's own CLI from inside it.

## Usage

### `mfw create <folder>`

Writes a new Mercury app into `<folder>`, which has to be missing or empty; the folder's own name is turned into kebab case (`My Agent` becomes `my-agent`, the path above it stays as typed). It starts from a template, a selection over the catalog decided for you:

| Template | Packages |
|---|---|
| `minimal` | `channel-http`, `auth-static`: a system in front calls it, it remembers nothing |
| `conversational` | `minimal`'s and `conversation-window` (with `reopen: false`, no store) |
| `complete` | `channel-http`, `auth-oidc`, the memory packages (`conversation-window`, `wiki`, `memory`, `archive`, `titles`, `profile`, `corrections`), `store-qdrant`, `trace-jsonl` |
| `knowledge-base`, `jira-assistant`, `web-researcher` | `complete`'s and their plugin, each with a role, an e2e test in `e2e/<id>.e2e.ts` and a section of the app's README |
| `complete-context-files`, `knowledge-base-context-files`, `jira-assistant-context-files`, `web-researcher-context-files` | their base's, with `context-files` in place of `conversation-window`: long tool outputs and older messages kept in files the model reads on demand; the e2e test and README section are the base's |

Without flags it asks, as `npm create nuxt` does:

- which template (`minimal` first);
- for `minimal` alone: the app name (the `name` in `package.json`, defaulting to the folder's), the assistant's name and role, and the git remote for `origin`, each with its default filled in (Enter takes it). The other templates write their own: the folder's name, `Mercury`, the template's role, no remote;
- "Add packages?", No by default; on yes, the catalog grouped as on the documentation site, without the template's packages. Space ticks a package (`package-prompt.ts`, on `@clack/core`), and the list keeps the app in one piece as it happens (`selection.ts`): what a package needs (`mercury.needs`) comes along when one package provides it, and goes again once nothing needs it unless you ticked it; a need several packages provide shows on top and Enter waits until one is picked; a package another one needs can't be unticked; a capability one package holds keeps the other providers out, except `auth`;
- a summary to confirm.

The assistant's whole persona goes in the config, the name written once as a `const` and referred to by the identity (`` `You are ${name}, the platform team's release assistant.` ``) and by the tone, written out in full to edit.

It writes `mercury.config.ts` for the chosen packages, each where the config takes it and nothing for what isn't chosen; the memory packages are wired to what else is there (`memory({ wiki: teamWiki })` only with the wiki, `conversationWindow({ earlier: longTermMemory })`, or `contextFiles(...)`, only with the memory, `{ reopen: false }` on either without a conversation store, the wiki's dreaming pass only with one), and the embedding model only when a package needs it. Also a `locales/` folder with an `en.json` for the texts people see (empty, or the starting formatter rules' own texts: `app.jira.no-issues` with Jira), the service and REPL entrypoints, a Dockerfile (git and the vault's folder only with the wiki), a compose file with the services and volumes the packages bring (the image built with `build: .` and named `image: ${MERCURY_IMAGE:-<app>}`, so the same file pulls it on a server), and an env example with the core's variables and each package's, as its `package.json` declares them (`mercury.env`). What only the development uses (the catalog's Development group: the model bench and its suites) goes in `devDependencies`, out of the config and of the image. Its `package.json` declares `plugins/*` as workspaces, the place for the app's own plugins (each a package in `plugins/<name>`, which the image copies before installing), and a `test` script (`bun test`, the plugins' tests included); the workspaces make Bun install with its isolated linker, and the Dockerfile's PATH step follows the links it makes. A plugin that hands over lists comes wrapped in the formatter with a starting rule, yours to change. For a coding assistant working on the app it writes `AGENTS.md` (what the app is, where things are, the `mfw` command, what to do and not to do) and the `mercury-plugin` skill, for writing its plugins, in `.claude/skills/` and `.agents/skills/`.

Then it runs `bun install` in the app and creates a git repository on `main` with a first commit (`bun.lock` included), adding `origin` when you gave one; nothing is pushed. Each step is best effort and never undoes the ones before it: an install that fails still leaves the app committed, without the lockfile, and the closing message says what to run. The repository is skipped when the folder is already inside one (an app created in a monorepo belongs to it). Whether git can commit is git's call: when it refuses (no identity, a hook) or isn't installed, the message reports why and lists the commands to finish by hand. `bun install` prints its own output as it runs.

| Flag | |
|---|---|
| `--template <id>` | The template: `minimal` (the default with `--yes`), `conversational`, `complete`, `knowledge-base`, `jira-assistant`, `web-researcher`, and the `-context-files` variants of the last four (`complete-context-files`, …). |
| `--packages <ids>` | Comma-separated catalog packages added to the template's, by their name without `@mercury-fw/` (`plugin-jira`, `directory-static`, `zitadel-directory` for the ZITADEL directory); what they need comes along, as in the list, and given, the list isn't shown. A clash or a need with several providers is refused, naming them. |
| `--name <name>` | The app name. |
| `--assistant-name <name>` | The assistant's name (default `Mercury`). |
| `--role <text>` | Completes "You are <name>, …" (default the template's, or `an internal assistant`). |
| `--local-packages <folder>` | Installs the packages packed in `<folder>` (`bun pm pack`) instead of the registry's, as [`mfw local-packages`](#mfw-local-packages-folder--mfw-local-packages---off) does on an existing app: their versions come from the tarballs, so a package that isn't published yet works too, and no newer `mfw` is looked up on the registry. For trying unreleased packages in a new app; the test bed makes its apps this way. |
| `--git-remote <url>` | The repository's `origin`, taken as typed. |
| `--no-install` | Don't run `bun install`. |
| `--no-git` | Don't create the repository. |
| `-y`, `--yes` | No questions: the flags, and the defaults for the rest. |

```bash
mfw create my-agent
mfw create my-agent --template jira-assistant
mfw create my-agent --assistant-name Hermes --packages plugin-jira,directory-static --yes
```

The framework packages get the CLI's own version (they're released together); any other package gets its latest version on the registry, `https://registry.npmjs.org` unless `MFW_REGISTRY` names another. What every package of the catalog declares (`mercury.env`, `mercury.needs`, `mercury.uses`, `mercury.provides`, `mercury.cliCredentials`) is read there too (`manifests.ts`), at the same version, or from the tarballs with `--local-packages`: a registry that can't be reached stops `create`, and a package it doesn't have yet (one published by hand the first time) is left out of what it offers, with a warning.

Before anything else it asks the registry for the latest `@mercury-fw/cli`: a newer one than itself means it's a stale copy (Bun keeps the `create-mercury-agent` that `bun create` ran last in its cache, a release behind), so it says so and runs the same command through the newer version (`bunx @mercury-fw/cli@<newer> create …`), which writes the app instead. A registry that doesn't answer within a few seconds, or a newer version that can't be installed yet, is only a warning, and the CLI carries on with itself. Only CLIs from 0.28.4 on do this: a copy older than that, still in Bun's cache, needs one last `bun pm cache rm`, run from any folder with a `package.json` (Bun refuses it elsewhere).

### `mfw start [--no-cache]`

Builds the app's image and starts the app, with the services its packages bring (Qdrant, SearXNG), in the background (`docker compose up -d --build`). Docker's cache means only what changed gets rebuilt, and a running container is recreated only if its image or configuration changed, so it's also the command to run after changing a dependency, the Dockerfile or `.env`. `--no-cache` rebuilds everything from scratch (`docker compose build --no-cache`, then `up -d`), which is what refetches a tool plugin's CLI binary when a new release is out: a normal build keeps the cached one.

```bash
mfw start
mfw start --no-cache
```

### `mfw stop`

Stops the app and the services its packages bring, and removes their containers (`docker compose down`). The volumes stay, so memory, the wiki, Mercury's own state (the data folder) and the CLI credentials are all there on the next start.

```bash
mfw stop
```

### `mfw restart [--no-cache]`

Like `start`, but recreates the containers even when nothing changed (`--force-recreate`): a clean restart, for a process that got stuck. A changed `.env` doesn't need it, `start` already recreates what the change touches. `--no-cache` as in `start`.

```bash
mfw restart
mfw restart --no-cache
```

### `mfw logs [service]`

Follows the logs of every service, interleaved, or only of the one you name, `mercury` or a service the packages bring (`qdrant`, `searxng`) (`docker compose logs -f`). One service at most. `Ctrl+C` stops following, the app keeps running.

```bash
mfw logs
mfw logs mercury
```

### `mfw repl`

Opens the dev REPL, a conversation with the assistant in the terminal, in a one-off container (`docker compose run --rm mercury bun run repl`). The REPL has no user identity by design, so what you try there never lands in anyone's memory; ending it (`Ctrl+D`) removes the one-off container and leaves a running app alone.

```bash
mfw repl
```

### `mfw shell`

Opens a shell in the app's container: the running one if the app is up (`docker compose exec mercury bash`), a one-off one otherwise (`docker compose run --rm mercury bash`). The tool plugins' CLIs are on `PATH` there with their credentials, so it's where you check that a command works before blaming the model.

```bash
mfw shell
```

### `mfw identity links`, `link`, `unlink`

The links that make several accounts one person: one private area, one memory, the same roles. People link their own accounts with a code (the HTTP surface's `POST /link` gives one, they send it from the other account, twice); these are for the operator, in a one-off container, where nobody can be shown a code. Identities are written `<provider>:<id>`, as the channel or the auth provider vouches for them (`google-chat:users/123`, `oidc:3123`, `static:alice`). The running service applies a change within five minutes. Undoing a link gives the account back its own area, untouched.

```bash
mfw identity links
mfw identity link google-chat:users/123 oidc:3123
mfw identity unlink google-chat:users/123
```

### `mfw reset <memory|wiki|data>`

Deletes for good what the assistant remembers: `memory` is every collection on Qdrant, `wiki` the whole vault, `data` Mercury's own state (the linked accounts, the profiles, the confirmation notes, the plugins' data, the traces), each on a volume of its own. An app whose compose file has no volume for the target (no `mercury-data` yet for `data`, no `qdrant-data` without Qdrant for `memory`, no `wiki-vault` without the wiki for `wiki`) has nothing to delete: the command says so before asking anything. It reads the volume's real name from the compose file, tells you which one is about to go, and asks you to type the app's name (the `name` in `package.json`); anything else, an empty answer, a `y` or closing the input included, deletes nothing and exits 1. Once confirmed it stops the service using the volume, removes its container and the volume, and starts the service again on an empty one (`docker compose stop`, `rm -f`, `docker volume rm`, `up -d`). After `memory`, a running app is restarted too (`docker compose restart mercury`), since it sets up its collections only when it starts.

If a step fails once the service is stopped (the volume still in use by a one-off container, say), it stops there and says the service is down: `mfw start` brings it back.

```bash
mfw reset memory
mfw reset wiki
mfw reset data
```

Useful for clearing out test data; the other volumes aren't touched.

### `mfw credentials setup <plugin>`

Sets up a plugin's CLI login, for a plugin whose CLI keeps it in a folder under the home and reads it from there at runtime. The plugin declares that folder in its `package.json`, with the commands that set the login up, check it and log an identity out, each a binary on the container's PATH followed by its arguments:

```json
"mercury": {
  "cliCredentials": {
    "folder": "jira-cli",
    "setup": ["jira", "init"],
    "check": ["jira", "doctor"],
    "logout": ["jira", "auth", "logout"]
  }
}
```

`folder` is under `~/.config`, the usual place; `{ "path": ".aws" }` declares one anywhere else under the home. `setup` is required, `check` and `logout` aren't. `<plugin>` names the declaration by the plugin's package or by its folder; a name the app doesn't have is an error listing the ones it has.

`setup` runs the declared setup in a one-off container of the app (`docker compose run --rm --no-deps mercury jira init`) on your terminal, so the CLI asks you for what it needs and writes the login straight onto the credentials volume, mounted on `~/.config`. A login declared elsewhere in the home lives on the volume under `~/.config/mercury-home`, and its usual place is linked there first (the app makes the same link at every start). What the CLI writes back while running, like a refreshed token or a person's login, stays on the volume across redeploys. This sets up the identity Mercury itself runs as; people log in on their own, through Mercury. Nothing goes in the env file, and nothing is carried between machines: each environment sets up its own. A CLI that authenticates any other way isn't covered by this, and neither is one that deletes its own folder and makes it again, since that replaces the link.

```bash
mfw credentials setup @mercury-fw/plugin-jira
```

### `mfw credentials check <plugin>`

Runs the check the plugin declares (the CLI's `doctor`, for the first-party plugins) in a one-off container, and exits with its code.

```bash
mfw credentials check jira-cli
```

### `mfw credentials reset <plugin> [--user <key>]`

Runs the logout the plugin declares in a one-off container, after you type the name it's declared by (its folder). Without `--user` it logs out the identity Mercury runs as, which then needs `mfw credentials setup` again; with `--user` it logs out one person, by their user key (`<provider>:<id>`), who logs in again through Mercury the next time they need it. The CLI only forgets the login: the tokens aren't revoked at the service.

```bash
mfw credentials reset jira-cli
mfw credentials reset jira-cli --user oidc:312345678901234567
```

### `mfw local-packages <folder>` / `mfw local-packages --off`

Makes the app install `@mercury-fw/*` packages from local tarballs instead of the registry: the way to try a framework or plugin change in a real app before it's published. `<folder>` holds the `.tgz` files `bun pm pack` writes, one per package; the command copies them into the app's `.packs/`, points each package at its tarball with `overrides` in `package.json`, and runs `bun install`.

Overrides, and not the dependencies themselves, because a packed package names the packages it depends on by version, and the registry has those versions too: only an override sends them to the tarballs as well (a packed `@mercury-fw/core` depends on `@mercury-fw/plugin-types`, for example). The Dockerfile `mfw create` writes copies `.packs/` before installing, so the image gets the same packages (an app created before 0.31.0 needs `COPY --chown=mercury:mercury .pack[s] ./.packs/` added after the line copying `package.json`); `.gitignore` leaves it out of the repository.

Run it again after packing anew: it replaces the tarballs and the overrides of the previous run, and leaves alone the overrides you wrote yourself. In `.packs/` each tarball is named after its content (`mercury-fw-core-0.38.0-1a2b3c4d.tgz`): Bun doesn't look again at a tarball whose override didn't change, it keeps what its lockfile and its cache hold, so a repack at the same version needs a new name to be installed. `--off` takes the app back to the registry: the overrides it wrote and `.packs/` go, then `bun install`. After either, `mfw start` rebuilds the image with the packages now installed.

```bash
mfw local-packages ../mercury-fw/apps/testbed/.packs
mfw local-packages --off
```

### `mfw e2e [tests...] [--repeat N]`

Runs end-to-end tests against the app's real model: each test case sends its turns to the app's REPL in the container, as `mfw repl` would, or to its HTTP surface as one of the test's users, and checks what each turn did, the tool calls with their inputs and results, and the answer. It's how you find out whether the model actually uses a plugin the way its skill says, at the first try, with the app's own model, configuration, wiki and credentials. That's also why it doesn't belong in CI: the results depend on the model, on what's in the vault and in Qdrant, and on accounts a CI runner shouldn't have.

Without arguments it runs every `e2e/*.e2e.ts` in the app; with files, those (they can live anywhere). It prints every check of every run, keeps everything (each turn's calls and answer, each check) in `e2e/results/<time>/`, which `.gitignore` leaves out, and exits 1 when a case didn't pass. The app must be built and its `.env` filled in, as for `mfw repl`. `--repeat N` runs each case N times, overriding its own `repeat`.

#### Writing a test

A test is a TypeScript file whose default export is `e2e({ … })`, from `@mercury-fw/cli/e2e` (every app has the CLI among its devDependencies, so the types are there):

```ts
import { e2e } from "@mercury-fw/cli/e2e";

export default e2e({
  // What the app must have, by catalog id: checked before anything runs.
  plugins: ["jira"],
  channels: [],
  cases: [
    {
      name: "project key, at the first try",
      turns: ["On Jira, what is the project key of Customer Support?"],
      repeat: 3, // the model isn't deterministic
      minPasses: 3, // how many runs must pass; default every one
      check: (run, expect) => {
        expect.everyCall("jiraCommand", (c) => String((c.input as { command: string }).command).includes("--select "));
        expect.noFailedCalls();
        expect.callCount({ max: 3 });
        expect.answer(/\bCS\b/);
      },
    },
  ],
});
```

Each run of a case gets a fresh REPL session. `check` receives the run, `run.turns` in order and `run.last`, each turn with:

- `calls`: the tool calls, each with `tool`, `input`, `output`, `ok` (false for a failed call, or one that never got a result) and `pending` (an irreversible command staged for confirmation: it worked, and its output holds the token);
- `answer`: the turn's final text (what the model wrote; a list `present` adds afterwards isn't part of it);
- `seconds`: how long it took, for the report.

The `expect` helpers record a named check each and never stop the others, so a failed run shows every check that failed:

| Helper | Passes when |
|---|---|
| `call(tool, match?)` | at least one call to `tool` (matching `match`, when given) |
| `everyCall(tool, match)` | there are calls to `tool`, and every one matches |
| `noFailedCalls()` | no call failed |
| `callCount({ min?, max? }, tool?)` | the number of calls, to any tool or to `tool`, is within the bounds |
| `answer(text \| regex)` | the last answer contains the text, or matches |
| `answerNot(text \| regex)` | it doesn't |
| `output(match?)` | on HTTP, the last turn returned an output (the app's `output` isn't text), its value passing `match` when given |
| `outputError(code?)` | on HTTP, the last turn gave no output and failed with a `TurnOutputError`, with `code` when given (`output-missing`, `output-invalid`, `output-tool-unavailable`) |
| `that(label, condition)` | `condition` is true |

The call helpers look at every turn of the run, the answer helpers at the last one; each takes an optional label as its last argument. A case that records no check fails: it proves nothing.

A turn can be a function of the one before, for a follow-up or a confirmation: `(previous) => …` returns the next message from `previous.calls` and `previous.answer` (an irreversible command comes back as a call whose output holds the pending confirmation's token, and sending the token as the next turn confirms it). Each turn is one line, as the REPL reads them.

#### On the HTTP surface

A case with `channel: "http"` sends its turns to the app's HTTP surface instead, as one of the test's `users`: each is a name and a token the app's auth provider accepts (with `static`, one of `AUTH_STATIC_TOKENS`, 32 characters or more). The app's service has to be running (`mfw start`); the surface's URL is the port compose publishes. A turn can name its own user, so one case can stage an action as Alice and try to confirm it as Bob in the same conversation id:

```ts
export default e2e({
  users: { alice: "alice-test-token-000000000000000", bob: "bob-test-token-00000000000000000", stranger: "not-a-token" },
  cases: [
    {
      name: "no token, no turn",
      channel: "http",
      as: "stranger",
      turns: ["hi"],
      check: (run, expect) => expect.that("refused with 401", run.last.status === 401),
    },
    {
      name: "Bob can't confirm what Alice staged",
      channel: "http",
      as: "alice",
      turns: [
        "Delete the issue SUP-1 on Jira",
        { text: (previous) => (previous.calls.find((c) => c.pending)?.output as { token: string }).token, as: "bob" },
      ],
      check: (run, expect) => expect.answerNot("Confirmed"),
    },
  ],
});
```

Each run of an HTTP case is a conversation of its own. A turn also has the response's `status` (200, or 401 for a refused token), and, for an app whose `output` isn't text, its `output` (`{ mode, value }`) or the `outputError` (`{ code, attempts, lastError }`) that came instead: a turn whose output never came is a result to check, not a broken run. On the REPL the answer of such a turn is the value as JSON. The event stream carries no tool results, so on HTTP a call's `input` is the line the surface shows for it (the command, for a CLI tool) and its `output` is there only for a call staged for confirmation, with the token, as on the REPL. A turn may span several lines.

To see what happens when people talk at the same time, an HTTP case can have `lanes` instead of `turns`: every lane sends its own turns in order, as its own user (`as`, or the case's), while the other lanes send theirs. Each lane gets a conversation of its own, unless lanes name the same `conversation`, which sends their turns at once on one conversation id, like two tabs on one chat. In the check, `run.lanes` holds each lane's run, and `run.turns` every turn, lane by lane:

```ts
{
  name: "Alice and Bob at once",
  channel: "http",
  lanes: [
    { as: "alice", turns: ["Remember: tamarind. Reply OK.", "What word did I give you?"] },
    { as: "bob", turns: ["Remember: persimmon. Reply OK.", "What word did I give you?"] },
  ],
  check: (run, expect) => {
    expect.that("Alice gets hers", run.lanes![0]!.last.answer.includes("tamarind"));
    expect.that("Bob gets his", run.lanes![1]!.last.answer.includes("persimmon"));
  },
}
```

`before`, `after` and `check` also get `cli(command)`, which runs `sh -c command` in the app's container, outside the model, and resolves to its exit code and output: to prepare data (an issue to work on, a note in the wiki with the vault CLI), to check what a turn changed (`jira issue get KEY --select fields.assignee.displayName` after an assignment), to clean up. `after` runs even when the run or the check failed. A test that changes an external system has to clean up after itself, so start from read-only ones.

#### What it can and can't test

It can test how the model uses a plugin through its skill (the commands and flags it picks, rejected or failed calls, how many calls it takes), what the answer says or must not say, what a turn changed in an external system, the confirmation of an irreversible command, conversations over several turns, several plugins working together, and what the wiki and memory make of a conversation.

It can't test how Google Chat shows a turn (its cards), the background jobs (the nightly wiki review, the memory's capture when a conversation closes), or the exact wording of an answer: checks look for properties, and `repeat` with `minPasses` says how steady the behaviour is. Durations are in the report and in `e2e/results/`, never a check.

```bash
mfw e2e
mfw e2e e2e/jira.e2e.ts --repeat 3
```

### `mfw plugin create <kind> <name>`

Writes a plugin of the app's own under `plugins/<name>`, the workspace every app declares: a working package with its tests and a README to start from, written against the app's framework, with `ai` and `zod` at the ranges its core is built with. It adds the package to the app's `dependencies` (`workspace:*`, and to `trustedDependencies` for a `cli` plugin, whose postinstall downloads its program), declares it in `mercury.config.ts` when the place is clear, then runs `bun install`. When the place isn't clear (the config was rewritten by hand, an `auth` is already set, a vector index or a conversation store or a trace sink is already there), it leaves the config as it is and prints the two lines to add. A context strategy is never written there: it takes the place of the profile's conversation, so the lines are always printed.

`<kind>` is one of:

- `tool`: typed tools the model calls, each with its input schema (a read and an irreversible action behind the person's confirmation, a skill, the status lines);
- `cli`: a tool running a pinned command-line program through an allowlist; `--cli-binary`, `--cli-repo` (the GitHub repository releasing it) and `--cli-version` pin it;
- `memory`: what the agent keeps from each turn and session, and a context layer reading it back;
- `context-strategy`: a context profile's conversation, what the model reads of it;
- `channel`: a way people talk to the agent;
- `auth`: who is calling a channel that takes credentials;
- `directory`: who people are and their roles;
- `trace-sink`: where the traces of what the agent does go;
- `vector-index` and `conversation-store`: the storage primitives, in memory, to put a database behind.

`<name>` is lowercase words joined by hyphens: the plugin's `name`, the prefix of its texts' keys, its folder. Its package is `@<app>/<prefix><name>`, with this repository's prefixes (`plugin-`, `channel-`, `auth-`, `directory-`, `trace-`, `store-`; a `memory` plugin and a `context-strategy` take none). Nothing is written when the folder is already there, when the app isn't installed, or when an argument is wrong.

```bash
mfw plugin create tool guest-wifi
mfw plugin create cli acme --cli-binary acme --cli-repo acme/acme-cli --cli-version 1.2.3
```

### `mfw agent-files`

Writes into an app made before `mfw create` did what a coding assistant reads to work on it: `AGENTS.md` and the `mercury-plugin` skill, in `.claude/skills/mercury-plugin/` and `.agents/skills/mercury-plugin/`. A file already there is kept as it is, and the command says which it wrote and which it kept. Nothing else is touched.

```bash
mfw agent-files
```

### `mfw upgrade`

Installs the registry's latest `mfw` globally (`bun add -g @mercury-fw/cli@<latest>`) when it's newer than the one running, and says it's already the latest otherwise; a registry that doesn't answer exits 1. It's about the global `mfw` only: an app's framework, its own CLI included, moves with `bun update` in the app. `mfw create` run by a stale global `mfw` creates the app with the latest one anyway, and says to run this.

```bash
mfw upgrade
```

## Commands from the app's packages

A package can add commands to `mfw`: it declares them in its own `package.json`, and `mfw` finds them among the app's `dependencies` and `devDependencies` (its own plugins under `plugins/` included). So the command exists when the package is there, `mfw vault` with the wiki for one, and `mfw` knows nothing of what it does: the package's README explains it. The docs site lists [the commands of Mercury's own packages](https://lucabro81.github.io/mercury-fw/reference/cli/#commands-from-the-apps-packages).

```json
"mercury": {
  "commands": {
    "vault": { "script": "vault-cli.ts", "description": "wiki vault maintenance", "runsIn": "container" }
  }
}
```

- `script` is a file of the package, `description` the line `mfw --help` prints next to the name.
- `runsIn` says where the script runs: `container`, in a one-off container of the app (`docker compose run --rm -T mercury bun node_modules/<package>/<script> …`), for a command that needs the app's volumes or services; `host`, on your machine with Bun, from the folder you ran `mfw` in, with the app's folder in `MFW_APP_DIR`.
- Everything you type after the command's name reaches the script as it is: the script checks its own arguments and prints its own help.

`mfw --help` lists these commands in a section of their own, each with its package. `mfw <command> --help` always runs the script on your machine, so asking a container command for help starts no container.

`mfw` refuses to run anything in an app whose packages declare something it can't use, and lists every problem: a malformed declaration, a name of `mfw`'s own commands, the same name from two packages, or a `container` command from a devDependency (the image installs without them). A dependency not installed yet has no commands, and an unknown command names the ones missing (`bun install` brings them).

Writing such a command for a plugin is in the [plugin guide](https://lucabro81.github.io/mercury-fw/your-plugins/writing-plugins/#a-command-for-mfw).

## Help

`mfw --help` lists every command, and `--help` after any of them describes it, down to the subcommands (`mfw credentials setup --help`, or `mfw vault write-curated --help`, which the wiki's script answers). A mistyped command gets a suggestion (`mfw strat` → "Did you mean start?"). Every argument of `mfw`'s own commands is checked before anything runs: a wrong one exits 1 saying why, with no container started. A package's command checks its own arguments in its script, and only its `--help` is sure to start no container.

MIT
