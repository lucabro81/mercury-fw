## Working protocol

The plan for every unit of work lives in its GitHub issue (see Development workflow): the source of truth for scope and decisions, and it outlives the PR. This file covers only stack and conventions, it doesn't duplicate planning. If the scope or a past decision isn't clear from the issues, ask instead of guessing.

## Development workflow

Every unit of work — a decision, a feature, or a bugfix — starts as a plan
approved in plan mode, becomes a GitHub issue, and ships through its own branch
and PR. Nothing goes straight to `main`. This workflow is the single source of
truth; the plan for a unit of work lives in its issue and never restates it.

1. **Plan first.** Draft the plan and propose it in plan mode. Nothing else
   starts, the issue included, until Luca has approved it there: an agreement
   reached in chat is not an approved plan.
2. **Issue with the approved plan.** Open a GitHub issue before writing code;
   the approved plan lives inside it (in its body, or a comment) — it's the
   source of truth and outlives the PR.
3. **Branch from the issue.** Create the working branch from the ticket with
   GitHub's own "create a branch" feature — `gh issue develop <n> --base main
   --name feat/<n>-<slug>` — so branch and issue stay linked. Never commit to
   `main` directly.
4. **TDD on the branch**, atomic commits, one changeset per issue; open a PR
   with `Closes #N`.
5. **Review gate.** Before merge, run two subagents over the change, each by
   its own subagent type and given only the issue number, the branch name and
   the review scope (the full branch on a reviewer's first round, the files
   changed since its last round afterwards), no conversation context:
   `cold-reviewer` (`.claude/agents/cold-reviewer.md`
   or `.vibe/agents/cold-reviewer.toml`), which judges the code against the
   issue, and `docs-auditor` (`.claude/agents/docs-auditor.md` or
   `.vibe/agents/docs-auditor.toml`), which checks both ways that what changed
   is documented (READMEs, `AGENTS.md`, the CLI's `--help`, the docs site, the
   changesets) and that the documentation matches the code. Findings are
   classified S1–S4 (S1/S2 block the merge; S3 is fixed with a regression
   test or deferred in a tracked issue; S4 is deferred); resolve them
   in-branch and re-run only the reviewers whose domain changed, until each
   approves — the loop always ends (the `mercury-review` skill holds the
   bounded exit conditions: 3 consecutive blocking rounds or 5 rounds total
   escalate to Luca with a written report).
6. **Merge on approval:** squash-merge (the issue auto-closes), sync `main`,
   delete the branch.
7. **Close the loop.** At the end of each unit of work, update project memory
   with anything worth carrying to a future session — in Vibe that means the
   personal knowledge under `.vibe/plugins/mercury-memory/ai.mistral.vibe/knowledge/`
   (not versioned; when adding an entry, drop the oldest one) — and bring
   `README.md` in line with the change whenever it affects what the README
   documents.

Bugfixes still follow the TDD rule below: discuss the root cause first, then a
regression test that fails before the fix and passes after.

### Vibe workflow tooling

The workflow above is encoded for Mistral Vibe under `.vibe/`, so the same
workflow runs natively in Vibe:

- **Skills** (`.vibe/skills/`) — one per phase, loaded on demand:
  `mercury-plan` (phase 1), `mercury-issue` (phase 2), `mercury-tdd` (phase 4,
  includes changeset creation), `mercury-review` (phase 5),
  `mercury-release` (phase 6, post-merge release on main).
- **Review scope** (`.vibe/tools/review_scope.py`) — computes the scope line
  the review-gate subagents are spawned with
  (`python3 .vibe/tools/review_scope.py [--since <sha>]`); covered by
  `.vibe/tools/test_review_scope.py` (`python3 .vibe/tools/test_review_scope.py`).
- **Agent profiles** (`.vibe/agents/`) — `cold-reviewer.toml` and
  `docs-auditor.toml`, the Vibe-native equivalents of the `.claude/agents/*.md`
  subagents, spawnable via Vibe's `task` tool. Keep them in sync with the
  `.claude/agents/*.md` files (a drift guard in
  `.vibe/tools/test_agent_profiles.py` fails when they diverge).
- **Personal memory** (`.vibe/plugins/mercury-memory/ai.mistral.vibe/knowledge/`)
  — Luca's project memory (Vibe knowledge); gitignored, never versioned,
  rotated by hand (when adding an entry, drop the oldest). Keep this file lean:
  shared, versioned conventions live here and in the skills/hooks, personal
  memory lives there.
- **Secrets guard** (`.vibe/hooks.toml`, `.vibe/tools/block_secrets.py`) —
  the `block-secrets` pre-tool hook: denies `.env`-shaped reads,
  `docker compose config` without `--no-interpolate`, and any command touching
  a `~/.config/*-cli/` credential directory; covered by
  `.vibe/tools/test_block_secrets.py`.

The workflow rules (never commit on `main`, no `rm -rf`, always a changeset)
are not enforced by local hooks: they hold by convention, through the agent's
approval layer and through the review gate — the responsibility stays with the
maintainer.

The plan phase uses Vibe's built-in `--agent plan` (read-only). For isolation,
`vibe --worktree <branch>` creates a dedicated git worktree per issue.

## What it is

Mercury is a framework for building your own agent, published on npm as `@mercury-fw/*`: an app declares its plugins, channels, auth provider and persona in `mercury.config.ts`, and `@mercury-fw/core` runs the rest. Apps are scaffolded with `bun create mercury-agent` (`mfw create`) and live in repositories of their own, the production instance included. This repo holds the framework, the first-party plugins and channels, the CLI, and a test bed (`apps/testbed`) where a change is tried live before it's published.

## Stack

- Runtime: Bun + TypeScript
- Tool calling: Vercel AI SDK — no agent framework on top (no LangChain, LlamaIndex, Mastra, etc.)
- LLM: models declared with a provider package (`@mercury-fw/provider-ollama` for an Ollama server, `@mercury-fw/provider-vllm` for a vLLM one, the address from `OLLAMA_HOST`/`VLLM_HOST` or the server's `host`), never hardcoded; the core knows no model server
- Vector store: Qdrant
- External integrations: plugins; the first-party ones wrap a pinned CLI binary per service (separate repo) through `@mercury-fw/cli-engine`
- Container: Docker, single container, Debian base (`oven/bun:1`) — not Alpine, see Operational notes below

## Non-negotiable principles

1. **Capabilities come from plugins.** Whatever the agent can do, a plugin contributes it; the core knows no service. A plugin built on a CLI uses `@mercury-fw/cli-engine`, and that engine's rules apply to it (see What NOT to do).
2. **No agent framework.** Custom orchestration on top of Vercel AI SDK only.
3. **Memory is plugins the app declares.** The turn is the unit: the core runs it, hands every plugin a record of it (`onTurnRecord`) and its hooks (`afterTurn`, `onSessionClose`), and keeps no memory of its own. The conversation is a plugin a context profile names (`@mercury-fw/conversation-window`; without one each turn reads only itself); the wiki (`@mercury-fw/wiki`), the archive (`@mercury-fw/archive`), the titles (`@mercury-fw/titles`), the profile tools (`@mercury-fw/profile`), the long-term memory (`@mercury-fw/memory`, episodes, facts, `recall_verbatim`, the recap layer) and the corrections (`@mercury-fw/corrections`) are plugins too, and `mfw create`'s `complete` template declares them all. Every one of them is enrichment that must fail soft when its store is empty or unreachable.
4. **Stateless container.** Anything that must survive a restart lives on an explicit external volume, never only in-process.
5. **Irreversible actions require explicit confirmation.** An explicit one-time token the user has to send back — never a "probably fine" inferred by the model, and never a keyword the model has to relay or the user has to remember. Mercury is a registered Chat app on Google Chat, so confirming there is a button click on the card Mercury sends; on the terminal it's pasting the bare token back. Same underlying token/store mechanism either way.

## What NOT to do

- Don't add heavy dependencies (frameworks, alternative vector stores, message brokers) without flagging it first
- Don't let `@mercury-fw/cli-engine` run a real shell (`sh -c`, pipes, redirects, chaining) — for a CLI-based plugin the model writes a command as free text, but the engine tokenizes it into an argv array itself (`packages/libs/cli-engine/command-parser.ts`) before spawning, and only binaries with a maintainer-authored, schema-valid config file (each plugin ships its own `<binary>.json`, validated by `@mercury-fw/cli-engine` when the plugin loads) whose argv matches an allowed prefix ever execute — a prefix marked `confirm: true` in that file is staged instead of run directly, and only executes once the exact token Mercury hands back comes in on its own — a card-button click on Google Chat, a bare pasted token on the terminal, no keyword required
- Don't assume where the LLM endpoint runs: a model's server comes from its provider's config or env (`OLLAMA_HOST` for provider-ollama, `VLLM_HOST` for provider-vllm), never a default in code

## Repo structure

Monorepo (Bun workspaces + Turborepo). The framework runtime is `@mercury-fw/core`
(`packages/libs/core`); the plugins and channels are siblings under `packages/`.
There's no instance in the repo: apps are scaffolded into their own
repositories. A change is tried live in the test bed (`apps/testbed`, a private
workspace): `bun run create <name>` there makes an app with this repo's
`mfw create` under `apps/testbed/apps/<name>` (ignored by git, outside the
workspace globs), installing this repo's packages packed as they'd go to npm
(`mfw local-packages`), so it runs the unreleased code in the scaffolded
Dockerfile with real credentials, and `mfw e2e` checks what its model does.
The procedure is in `apps/testbed/README.md`.

`packages/dev` holds what an app uses only while it's developed, as
devDependencies. `@mercury-fw/model-bench` (#246, #430, #304) scores how a
model copes with a task and brings `mfw bench`: it composes the core in-process
with what a suite's `compose` returns and nothing else (the plugins, the
conversation, the stores; a suite's stand-ins for the services report what they
can't answer with `miss`), and runs the suite's tasks as real turns on the
models the app's unversioned `bench/models.ts` exports, declared on its provider packages' servers. The suites are the
app's own (`bench/<suite>/index.ts`) and its packages' (`mercury.bench` in
their package.json), such as `@mercury-fw/bench-jira`, built on a fake CLI
answering from fixtures. The app's environment variables never reach a run
(`clean-env.ts`, a list of what stays): a suite declares stand-in values in its
`env`. `run` runs every combination of suites and models, or of models and
setups (each skill on, off or a candidate) on one suite, and prints a scorecard
per combination, its results in `--out`, resumed when cut short; `compare`
describes how two runs differing in the model or in the skills differ, beyond
the noise or not; `train` runs SkillOpt (pinned in `skillopt.json`, run with
uv, never installed) through the Python adapter in `python/`, whose rollouts
are `run`s. Moving the pin is `bun run update-skillopt [--ref <ref>]` from the
repo root: it moves only once the adapter's smoke check and its tests (`bun run
test:skillopt-adapter`) pass on the new commit. The bench in this repository is
run from a test bed app, like any other change tried live. See
`packages/dev/model-bench/README.md`.

`apps/cli` is the Mercury CLI (`@mercury-fw/cli`, bin `mfw`): `mfw create
<folder>` writes a new app from a template (`templates.ts`: `minimal`, the HTTP
channel and a static token, up to `complete`, the whole memory with Qdrant, and
agents set up for a task, those with tools also as a `-context-files` variant
keeping the conversation in files) plus the packages added from a hand-written catalog
of every package an app can have (`catalog.ts`, grouped as on the docs site,
each entry saying how it's written into the app), picked in a live list on
`@clack/core` (`package-prompt.ts`) over a selection that ticks what a package
needs and keeps out what clashes (`selection.ts`), or given as `--template`
and `--packages`; what each package declares (`mercury.env`, the capabilities,
`mercury.cliCredentials`) is read from the registry (`manifests.ts`), the
framework at the CLI's own version and any other package at its latest, a
package the registry doesn't have yet left out with a warning; it then runs
`bun install` and commits the app to a new git repository (`finish.ts`;
`--no-install`, `--no-git`, `--git-remote`, nothing pushed); the app's
`package.json` declares `plugins/*` as workspaces, the place for its own
plugins; Bun installs with its isolated linker (the workspaces' default), and
the Dockerfile's PATH step follows the links it makes. Every other command operates an app from
inside its folder (`app/`: `start`/`stop`/`restart`, `logs`, `repl`, `shell`,
`identity`, `reset`, `credentials setup|check|reset`, `local-packages`, `e2e`, `plugin create`, `agent-files`), as `docker compose` calls (or a REPL session driven through `/dump` for `e2e`, or a plugin package written under `plugins/` for `plugin create`); the commands of one package are that package's own, declared in its `package.json` (`mercury.commands`: a script, a description, `runsIn` host or container) and found among the app's dependencies (`app/package-commands.ts`), so `mfw vault` comes with the wiki, `mfw qdrant` with store-qdrant, `mfw google-chat` with the Google Chat channel, `mfw auth-static` with the static auth provider, `mfw bench` with the model bench, each explained in its package's README; a package also declares the environment variables it reads (`mercury.env`, `package-env.ts`), which the docs site shows and `mfw create`'s catalog keeps a tested copy of, and the capabilities it needs, uses and provides (`mercury.needs`, `mercury.uses`, `mercury.provides`, `package-capabilities.ts`: names, never packages, such as `vectorIndex`, `auth`, `wikiNotes`), which the docs site shows with the packages on the other side; mfw hands the script everything after the command's name, and runs it on the host for `--help`; `mfw` is installed
globally (`bun add -g @mercury-fw/cli`, `mfw upgrade`); an app also gets the CLI as a
devDependency at the framework's version, and inside an app a global `mfw` at another
version hands the command over to it (`MFW_DEFERRED`), so the app's commands match its framework. No "plumbing" commands mirroring
compose: whoever wants that uses compose directly. The command line is declared
with commander (`program.ts`): arguments are validated and help is generated at
every level, so a new command is a `program.command(...)` plus its function in
`app/commands.ts`. `apps/create-mercury-agent` is the same command
under the `bun create mercury-agent` name.

```
mercury/                       # repo root
├── AGENTS.md                  # these conventions — read by every AI agent (Claude Code, Vibe, …)
├── README.md
├── turbo.json
├── .changeset/                # repo-level release state
├── .vibe/                     # Vibe workflow tooling — skills, agent profiles, hooks, review tooling (in Development workflow)
├── scripts/                   # release tooling: release.ts (versions + tags), publish.ts (types + pack check + bun pm pack + npm publish), github-releases.ts (a GitHub Release per published tag), build-types.ts, check-pack.ts, workspaces.ts; update-skillopt.ts, test-skillopt-adapter.ts, bench-power.ts (the model bench's: its SkillOpt pin, the adapter's tests, the simulation behind its README's dataset sizes); new-plugin.ts (`bun run new-plugin <kind> <name>`: a first-party plugin package from the templates `mfw plugin create` uses, its changeset, the `fixed` group for memory, context strategies, trace sinks and stores unless `--independent` (`--framework` for the others), its README shaped as its catalog page and its manifest's `description`, `mercury.env` and, for a provider kind, `mercury.provides`, the `mfw create` catalog entry with `--catalog`, a `cli` plugin's program with `--cli-binary`, `--cli-repo`, `--cli-version`)
├── packages/                  # grouped into per-role buckets; every workspace is @mercury-fw/*
│   ├── types/
│   │   ├── plugin-types/          # the shared Plugin contract (tools, version 7) — types + apiVersion + skill/status helpers + the hooks after a turn, on each turn's and resolved confirmation's record (`TurnRecord`, `archivedMessages`: the messages an archive keeps of it; a turn's answer carries its `output`, a `TurnOutput` of an `OutputMode`, when the instance asks for one other than text) and on a session's close + `ctx.job` + the context layer and its knobs + the texts a person sees (`Messages`, `Params`, `Translate`) + the primitives a plugin can use (`needs`: the vector index, the conversation store and `StoredMessage`, `embed`; the background model, `daily`, `profiles`, `toolLog`) + the conversation a plugin keeps (`ConversationOwner`, the `CompressionReport` it gives back, `formatTurnStamp` for the messages it brings back, and the optional `Conversation` methods deciding what else the model reads: `toolOutput`, `pastCall`, `turnIndex`, `placeLayers` with `LayerBlocks`) + what a provider package declares its server with (model-server.ts: `declareServer`, the checks on names, limits and settings every provider shares, `serverAddress`), imported by core and plugins
│   │   └── channel-types/         # the shared ChannelPlugin contract (channels, version 7) — Provider/TurnSink + confirm helpers + the channel's texts (`messages`, `ctx.i18n`, `languageHint`, `FinalizeInfo.pendingNote`) + the outputs a channel takes besides text (`ChannelPlugin.outputs`, `channelOutputs`; the type `ChannelPlugin<O>` says them too, checked by `defineMercuryConfig`), a turn's `FinalizeInfo.output` and the `TurnOutputError` a turn throws without it (`isTurnOutputError`) + the turn's `timeZoneHint` and the person's settings (`ctx.settings`) + renaming the person's conversations (`ctx.conversations`) + the instance's context for its admins (`ctx.contextAdmin`) + the providers declared beside the channels (`AuthPlugin`, `DirectoryPlugin`, `TraceSinkPlugin`, `VectorIndexPlugin`, `ConversationStorePlugin`, whose primitives it re-exports from the plugin contract), imported by core and channels
│   ├── channels/
│   │   ├── channel-google-chat/   # Google Chat channel plugin: the registered-app transport (Pub/Sub + REST), loaded by the channel loader; google-chat-cli.ts (+ env-file.ts), its own `mfw google-chat set-key`
│   │   └── channel-http/          # HTTP channel plugin: the opt-in conversational HTTP surface (SSE /turn, /confirm, read routes, PATCH /me, PATCH /conversation, the /context routes, OpenAPI) for a custom UI; needs an auth provider
│   ├── auth/
│   │   ├── auth-oidc/             # auth provider: verifies an OpenID Connect bearer token (issuer's JWKS via jose) into a Principal
│   │   └── auth-static/           # auth provider: a fixed token→principal map from AUTH_STATIC_TOKENS (tokens of 32+ chars or their sha256: digests), for a service in front of the agent and for tests; `mfw auth-static new-token`
│   ├── directories/
│   │   └── directory-static/      # user directory: people, their channel identities and roles, from DIRECTORY_STATIC_PEOPLE
│   ├── tools/
│   │   ├── plugin-jira/           # Jira plugin: allowlist, SKILL.md, issue-list extractor + the typed kinds of list it emits (JiraDisplays), pinned CLI binary
│   │   ├── plugin-confluence/     # Confluence plugin: read-only allowlist, SKILL.md, page-list/child-pages extractor + the typed kinds of list it emits (ConfluenceDisplays), pinned CLI binary
│   │   ├── plugin-bitbucket/      # Bitbucket plugin: allowlist + pinned CLI binary (the minimal plugin shape)
│   │   ├── plugin-atlassian-admin/ # atlassian-admin plugin: allowlist + pinned CLI binary (read-only)
│   │   ├── plugin-web-search/     # web search plugin (no CLI, acts as no one): web_search through a WebSearchBackend package, web_fetch with host allowlist (instance + per person, in dataDir), SSRF guard, two-choice confirmation for unknown hosts, Readability extraction, sources guard
│   │   ├── web-search-searxng/    # SearXNG as plugin-web-search's backend (WebSearchBackend); mfw create adds the searxng compose service + searxng/settings.yml
│   │   └── plugin-zitadel/        # ZITADEL plugin: allowlist + pinned CLI binary (read-only, as the person), plus ZITADEL as the user directory (zitadelDirectory: OIDC subjects, project roles, via the CLI's service user)
│   ├── formatters/
│   │   └── formatter/             # @mercury-fw/formatter — applies an instance's per-kind rules to the lists a data plugin emits (formatterPlugin + formatter); holds no format of its own
│   ├── stores/
│   │   └── store-qdrant/          # @mercury-fw/store-qdrant — Qdrant as the vector index (qdrantIndex) and the conversation store (qdrantConversations, with the one-time copy of an older archive), plus qdrant-cli.ts, its own `mfw qdrant`; in the framework's fixed group, what the `complete` template declares
│   ├── providers/
│   │   ├── provider-ollama/       # @mercury-fw/provider-ollama — an Ollama server (ollama({ name, host, capacity, backgroundSlots }): a `ModelServer`) and the models declared on it (its `model` and `embedding`), each handle carrying the server the core builds, describes and checks it through (the settings, /api/ps for the context window, /api/tags for health, /api/show and /v1 for the model bench); in the framework's fixed group, what every template declares its models with
│   │   └── provider-vllm/         # @mercury-fw/provider-vllm — a vLLM server (vllm({ name, host, apiKey, capacity, backgroundSlots })) and the models and LoRA adapters declared on it, on the AI SDK's `@ai-sdk/openai-compatible` with what OpenAI's protocol has no word for added to each request (`think` as `chat_template_kwargs.enable_thinking`, `top_k`); /v1/models for the context window and the weights, plus /health for health; in the framework's fixed group, added to an app by hand (`mfw create` doesn't offer it yet)
│   ├── traces/
│   │   └── trace-jsonl/           # @mercury-fw/trace-jsonl — the default trace sink: a JSONL file per day in the core's data folder, the last days with activity kept; in the framework's fixed group, what the `complete` template declares
│   ├── memory/
│   │   ├── conversation-window/   # @mercury-fw/conversation-window — the conversation a context profile keeps (`conversationWindow`): the window the model reads, its summary or truncation past a size (reported to the core as a `CompressionReport`), a reopened conversation from the conversation store with the summaries `earlier` reads, `recall_tool_calls` on `ctx.toolLog`; in the framework's fixed group, what the `complete` template declares
│   │   ├── context-files/         # @mercury-fw/context-files — a context strategy in place of conversation-window (`contextFiles`): long tool outputs, the older messages past the window's size and, on request, the session layers kept in files of the plugin's data folder (one folder per session, kept past the session's close and removed once unused for `cleanup.afterDays`, 7), an index of them in front of each message, read in pieces with `read_context_file` / `search_context_files`, the `context-files` skill; built on conversation-window's exported window and reopening; in the framework's fixed group, what the `-context-files` templates declare in place of conversation-window (the two provide `conversation`, so `mfw create`'s list keeps one)
│   │   ├── archive/               # @mercury-fw/archive — every conversation word for word in the conversation store (`archive`), written from each turn's record (`onTurnRecord`, `archivedMessages`), never the operator's; in the framework's fixed group, what the `complete` template declares
│   │   ├── titles/                # @mercury-fw/titles — each conversation's generated title (`titles`), after the first turn the person wrote (`afterTurn`, a `ctx.job` on the background model), never replacing the person's; in the framework's fixed group, what the `complete` template declares
│   │   ├── memory/                # @mercury-fw/memory — the long-term memory (`memory({ wiki?, captureEvery? })`): episodes every few messages and on a session's close (`afterTurn`/`onSessionClose`, a `ctx.job` on the background model), facts promoted through the wiki's `notes`, every turn's messages indexed for `recall_verbatim` (`onTurnRecord`), a `session` layer with the last conversation's recap, `summariesOf` for `conversationWindow({ earlier })`, the spaces made at first use and pre-key ids moved; in the framework's fixed group, what the `complete` template declares
│   │   ├── corrections/           # @mercury-fw/corrections — what the agent learns about using a tool (`corrections({ wiki })`): a failed command and a later one that worked in the same turn (`afterTurn`), described by the background model, kept in `tool_corrections` and promoted to `curated/standards/` through the wiki's `notes`; in the framework's fixed group, what the `complete` template declares
│   │   ├── profile/               # @mercury-fw/profile — `set_preferred_name`, `set_time_zone`, `set_preferred_language` and what the model reads about them (`profile`), on `ctx.profiles`; in the framework's fixed group, what the `complete` template declares
│   │   └── wiki/                  # @mercury-fw/wiki — the team's wiki (`wiki`): the git-backed vault (common `curated/` + per-person `users/<key>/`, `personal/` to the model), the wiki tools for each person and what the model reads about them, a `session` layer with `index.md`, the nightly review on `ctx.daily` (each pass a `ctx.job`; it signs what it writes `author: mercury-review`, leaves locked notes alone and opens entries in `review/` for a person instead; with `review: { dreaming }`, which `mfw create` turns on, it ends with the dreaming pass, the notes used that day checked against the conversations they were used in, `onTurnRecord` recording the uses and `needs: ["conversationStore"]`), vault-cli.ts, its own `mfw vault`, the `notes` the memory plugins promote facts and corrections through (deterministic consolidation); in the framework's fixed group, what the `complete` template declares
│   ├── dev/                       # devDependencies: nothing here runs with the agent
│   │   ├── model-bench/           # @mercury-fw/model-bench — scores models on suites, `mfw bench`; in the framework's fixed group. index.ts (what a suite imports: defineSuite, the contract, createFakeCli); src/: contract.ts, app.ts (the app's bench/ folder), load.ts (the suites found), clean-env.ts, fixtures.ts (the fake CLI), harness.ts (composes a suite, runs and scores its tasks), mercury-conversation.ts (the core composed in-process), models.ts (bench/models.ts, what the model's provider says of it), setup.ts (--setup), skill-override.ts (a skill on, off or a candidate), matrix.ts (the combinations' files, resuming, the estimate, the summary), scorecard.ts, report.ts, build-watch.ts, program.ts (`run`, `compare`, `train`), conditions.ts (what a run was made under), compare.ts + stats.ts (the difference and its bootstrap), train.ts + skillopt.ts + skillopt-out.ts (SkillOpt's config, its uv argv, what it reads of a run); python/ (the SkillOpt adapter); skillopt.json (the pin), skillopt-defaults.yaml
│   │   └── bench-jira/            # @mercury-fw/bench-jira — the suite jira: a made-up Jira (world.ts, jql.ts, jira-cli.ts), its tasks and checks; always at plugin-jira's version (their own fixed group)
│   ├── libs/
│   │   ├── core/                 # @mercury-fw/core — the framework runtime: composeMercury + loaders + engines wiring + turn pipeline. See its own tree below
│   │   ├── kit/                  # @mercury-fw/kit — the plugin-authoring facade: re-exports plugin-types + channel-types (the future SDK #27 lands here). Apps consume core; authors consume kit
│   │   ├── cli-engine/            # the CLI-execution mechanism (parser/executor/allowlist) every CLI plugin builds its tool with
│   │   ├── confirm-engine/       # the core-owned confirm mechanism (store + stage + resolve), consumed by the core, injected into channels
│   │   └── utils/                 # shared dependency-free helpers: CLI-binary provisioning, the CLI login folder a plugin declares (`mercury.cliCredentials`)
│   └── config/
│       └── typescript-config/     # the shared Bun tsconfig every workspace extends
└── apps/
    ├── create-mercury-agent/     # what `bun create mercury-agent` runs: `mfw create`, nothing of its own
    ├── docs/                  # private: the documentation site, Astro + Starlight (#60): pages in src/content/docs, the theme in src/styles/theme.css (one file, its colors checked for contrast by src/lib/contrast.test.ts), header/footer/home in src/components, the package catalog (every public package outside `libs/`, `types/` and `config/`, grouped by folder) generated by scripts/packages.ts from each package's README, with the facts its `package.json` declares (`description`, `mercury.env`, `mercury.needs`, `mercury.uses`, `mercury.provides`, `mercury.commands`; a capability needed or used that no package provides, other than `embedding`, which the app's config meets, stops the build), the libraries a plugin author imports (kit, cli-engine, utils: `LIBRARIES`) the same way under `your-plugins/libraries/`, the sections in the order you go deeper (Concepts, Getting started, Composing the app, Your plugins, In production, Cookbook, Reference), the contracts' and those libraries' reference generated by typedoc, the changelog from the GitHub Releases; tests/ checks the built site (axe, links); published on GitHub Pages (`https://lucabro81.github.io/mercury-fw/`) by `publish.yml` after each release, the HTTP API reference under `reference/http-api/`
    ├── cli/                   # @mercury-fw/cli — program.ts (the command line, commander), `mfw create <folder>`: catalog.ts (every package it can add, by group, and how each is written into the app), templates.ts (`--template`: from minimal to complete and agents set up for a task, their e2e tests from template/templates/, a role, a README section; `-context-files` variants with context-files in place of conversation-window), selection.ts (what's needed comes along, clashes are kept out), package-prompt.ts (the live list, @clack/core), manifests.ts + registry.ts (what each package declares, from the registry or the tarballs), render.ts (packages + manifests → files), write.ts, wizard.ts (@clack/prompts), finish.ts (install + first commit), template/*.tpl (static files, imported as text); app/ (find-app.ts, commands.ts: the commands that operate an app; package-commands.ts: the commands the app's packages declare; local-packages.ts; plugin-create.ts: `mfw plugin create`); agent-files.ts (AGENTS.md and the `mercury-plugin` skill, from template/AGENTS.md.tpl and template/skills/, for `mfw create` and `mfw agent-files`); plugin/ (the plugins `mfw plugin create` writes: kinds.ts, one per contract, render.ts, declare.ts: the app's package.json and config, templates/<kind>/*.tpl, generated.test.ts: every kind typechecks and passes its own tests); e2e/ (the e2e test format, runner, and the REPL and HTTP sessions behind `mfw e2e`, `@mercury-fw/cli/e2e`)
    └── testbed/               # private: create.ts/pack.ts make apps under apps/ (ignored) on this repo's packed packages; tests/example.e2e.ts, a template; README.md, the procedure
```

Naming: every workspace is `@mercury-fw/*`. The role is read from the bucket
folder plus the name prefix (`plugin-*`, `channel-*`, `*-types`), not encoded
again in the name. Workspace names must be unique repo-wide — the folder doesn't
namespace them.

The framework runtime an app's entrypoints call into lives in `@mercury-fw/core`
(`packages/libs/core/src`), config-agnostic — `composeMercury(config)` takes the
instance's config as a parameter, it never imports a `mercury.config.ts`:

```
packages/libs/core/
├── index.ts                 # public barrel — composeMercury, defineMercuryConfig, the loaders, createTerminalProvider
└── src/
    ├── compose.ts            # builds the instance from the config it's given (model/tools/memory/turn pipeline); returns handleTurn + deferred start closures
    ├── model/                # the models an instance declares, by role (models.ts: turn/background/embedding, each built through the server its handle carries), the queues of model work, one per server (scheduler.ts: turns first, background work in steps in the slots every model on the server shares, a model's own cap, the server's per-minute limits, the wait after a 429, the checks every provider's servers and handles go through)
    ├── session/               # the conversation a turn reads (history.ts: the contract's, or none when the profile names no plugin, each turn reading only itself) + agent-turn loop + the system prompt (the plugins offered with their descriptions, their fragments and skill descriptors) + the stamp on each turn (turn-stamp.ts: when and where the person wrote it, the time zone it's in) + the open conversations, one per session, kept by the plugin the profile names (conversations.ts, which turns the plugin's compression reports into `history.compressed`) + what a turn returns (turn-output.ts: the config's `output`, `toolOf`, its resolution at startup, the probe watching the tool that ends the turn; agent-turn.ts runs it, with the retries and the `TurnOutputError`) + the conversation's own view of tool outputs inside a turn (tool-output-view.ts) + the turn's step limit, a profile's `maxSteps` (agent-turn.ts)
    ├── data/                 # the core's data folder (data-dir.ts): MERCURY_DATA_PATH, required, where Mercury's own state lives (account links, profiles, plugins' data, traces and their secret, the context's settings and change log); the confirmation notes (confirmation-notes.ts: `confirmations/<key>/<token>.md`, what the primer's open references and `resolve_reference` read); the one-time copy of an older vault's `.mercury/` and confirmation notes into it; the declared vector index's and conversation store's loaders (vector-index-loader.ts, conversation-store-loader.ts, which also says when no plugin uses the store), the store's setup retried in the background until it answers (when-reachable.ts)
    ├── config/               # defineMercuryConfig + the MercuryConfig contract (plugins, channels, persona, context)
    ├── context/              # what the model reads besides the conversation (context.ts): the config's profiles checked at startup (their layers and the plugin keeping their conversation), a person's profile by role, session layers in the system prompt, turn layers in front of the message, whole blocks within the budget; the knobs' checks (knobs.ts); a profile's budget, order and knobs changed while running, kept in the data folder with a change log (context-settings.ts); who may, `mercury.context-admin` (context-admin.ts)
    ├── tools/                 # CLI executor + command parser/allowlist (cli-tool.ts) + config schema/loader/version-check + the display channel (display-channel.ts: strips and stashes every plugin tool's display) + the display store and `present`
    ├── plugins/               # generic fail-soft tool-plugin loader (plugin-loader.ts; refuses a plugin with no description, whose `messages` reach outside its name, or named `core`/`app`), what each person is offered (offering.ts: act-as-self, access.plugins, the plugins listed with their descriptions) and the tools acting as Mercury for them (act-as-self.ts), the tool that ends the turn wrapped under the display channel (offered-tools.ts), the plugins' hooks after a turn, on each turn's record and on a session's close, for the plugins offered (plugin-hooks.ts), the manifest
    ├── router/
    │   ├── turn-runner.ts      # shared per-turn driver every provider funnels through, one turn at a time per session; with an `output` other than text, no streamed answer, guards or displays, and the output handed to `finalize`
    │   ├── session-lock.ts     # the per-session queue the turn runner and the idle sweep share
    │   ├── channel-loader.ts   # generic fail-soft channel-plugin loader — turns the hand-listed channel set into started providers; refuses a channel whose `messages` reach outside its name (or named `core`/`app`), and gives the loadable channels' texts to the instance's languages (`channelMessages`)
    │   ├── auth-loader.ts      # builds the declared auth provider into the `authenticate` channels get; fail-soft and closed (no provider ⇒ HTTP doesn't start)
    │   ├── directory-loader.ts # builds the declared user directory; closed when it fails (nobody but the terminal is let in)
    │   ├── terminal.ts         # the REPL loop (stdin/stdout), driven by the app's repl.ts — a dev console, not a channel
    │   └── tool-log.ts         # terminal-only debug visibility helpers
    ├── identity/              # who sees what, decided in one place: who a principal is (people.ts: account links first, then the directory, cached, closed for unknown people by default, failing closed), the account links Mercury owns (links.ts, a file in the data folder; linking.ts, the one-time code; links-cli.ts, behind `mfw identity`), the user key (`<provider>:<id>`), the per-person channel reads and settings (channel-settings.ts: the time zone a UI saves; channel-conversations.ts: a conversation's title the person chooses), people's profiles as plugins get them (plugin-profiles.ts), people's pending logins to the services plugins act on as them, the startup migration of pre-key data
    ├── i18n/                  # the texts a person sees, in their language: the core's English catalog (core-messages.ts) and the loaded plugins' and channels' (`instanceI18n`), the instance's language files over them (its own `app.` keys declared by its `locales/en.json`), each person's language (their profile, the channel's language hint, then the default), the startup report of missing keys
    ├── credentials/           # at startup, links each plugin-declared CLI login kept outside ~/.config to the credentials volume, and reports one not set up yet
    ├── memory/                # the channels' reads of the archive and of the conversation titles (verbatim-archive-store.ts, conversation-titles-store.ts) kept in the declared conversation store, written by the archive and titles plugins; the embedding model behind `ctx.embed` (embedder.ts)
    ├── traces/                # the events of what the instance does (#23): the tracer, the one place an event is cut to the instance's level and its person and session pseudonymised (tracer.ts), the secret the pseudonyms come from (trace-secret.ts, in the data folder), the declared sink's loader, what a model step and a compression become as events
    └── cron/                  # the idle sweep closing quiet sessions for the plugins' `onSessionClose` (idle-session-cron.ts, idle-session-scanner.ts), the plugins' daily work at a set time (daily.ts)
```

## Versioning & changelog

SemVer via [Changesets](https://github.com/changesets/changesets); every package's `CHANGELOG.md` is public, same audience as the READMEs.

- **The framework moves in lockstep**: the Changesets `fixed` group (`.changeset/config.json`) holds core, the contracts, kit, cli-engine, confirm-engine, utils, formatter, trace-jsonl, store-qdrant, provider-ollama, provider-vllm, conversation-window, context-files, wiki, archive, titles, profile, memory, corrections, model-bench, the CLI and `create-mercury-agent`, so they always share one version, tagged `vX.Y.Z`. It has to stay the first of the `fixed` groups, which the release scripts read as the framework's; the ones after it pair a plugin with its suite for the bench (`plugin-jira` and `bench-jira`), always at one version. **Plugins, channels and auth providers are versioned on their own** (tagged `<name>@<version>`): their `@mercury-fw/*` dependencies are `peerDependencies` from the framework version that brings the contract they're written for to the end of the `0.x` line (`>=0.54.0 <1.0.0`, the lower bound raised when a contract they build on changes; `workspace:*` as devDependencies for local development), and the real compatibility gate is `apiVersion`, checked at load time. The reference app `mercury` is private and outside the group.
- Everything follows the latest minor of its current major: caret ranges for npm dependencies (refreshed with `bun update`, never `--latest`), `bun-version: "1.x"` and `node-version: "24"` in CI, actions on their major tag, images on their major tag (`oven/bun:1`, `qdrant/qdrant:v1`). `devEngines` asks for Bun `^1.4.2` because Turbo refuses a `devEngines.packageManager` without a version. A major upgrade is never part of that: each one gets its own issue, its changelog read and its own verification. An exact pin only once an update breaks something, with the reason next to it.
- No exact pins on external dependencies: caret ranges, and `bun.lock` is what makes the repo reproducible. A published package with a pinned dependency can't share it with the rest of the app (that's how two `@ai-sdk/provider` copies broke a scaffolded app's typecheck).
- Every relevant change gets a changeset: `bun run changeset`, naming the packages it actually touches. Changeset descriptions are public text: no `D-XX`/`S-XX`/milestone references, no internal-only context. They are telegraphic: one bullet per change, only what is different for whoever uses the package, no how or why, as `.claude/skills/create-changeset/SKILL.md` describes.
- No batching: consume each changeset right after the change it documents, with `bun run release` from the repo root (`changeset version`, lockfile refresh, commit, tags; see `scripts/release.ts`), then push with tags.
- Every pull request runs `.github/workflows/ci.yml`: typecheck, every test, the pack check publishing runs (`build-types` then `check-pack --types`), and the model bench's SkillOpt adapter tests (`bun run test:skillopt-adapter`, with uv). A private workspace goes on `check-pack.ts`'s list, or both CI and the publish stop on it.
- Publishing happens in CI (`.github/workflows/publish.yml`, #63, #67): every push to `main` touching a `package.json` runs typecheck and tests, then `scripts/publish.ts`, which builds the type declarations, runs `check-pack --types`, packs each public workspace whose version isn't on the registry yet with `bun pm pack` (it rewrites `workspace:*`) and publishes the tarball with `npm publish` (so only a pushed release publishes anything). npm takes minutes to show a version it has just taken, so a rerun right after a failed run may publish one again: npm's refusal of a version it already has (`E409` previously staged, `E403` previously published) counts as published, and the run goes on. No token anywhere: npm's trusted publishing lets `publish.yml` publish through OIDC, and it needs `npm publish`, which `bun publish` isn't. Every published package already has its trusted publisher. A new plugin starts with `bun run new-plugin <kind> <name>` (`scripts/new-plugin.ts`, its flags in the repo tree above), which prints the steps below. A brand-new package (a new plugin) can't be trusted before it exists, so its first version is published by hand, then a maintainer runs `npm trust github <package> --file publish.yml --repo lucabro81/mercury-fw --allow-publish --yes` after `npm login` (2FA, npm 11.15.0 or later), from outside the repo: inside it npm reads the root `devEngines` (Bun) and refuses to run. Only `main` publishes; a dispatch defaults to a dry run, which packs everything and runs `npm publish --dry-run`, no credentials needed. Binding the publisher to a main-only environment is #71. Not triggered by tags: GitHub drops tag events when more than three are pushed at once. Locally, `bun run publish-packages` is for rehearsals only. Never `changeset publish` or `npm publish` on a workspace folder: both leave `workspace:*` in the published manifests. Rehearse against a throwaway Verdaccio with `--registry`; Bun caches packages by `name@version`, so clear it (`bun pm cache rm`) before reinstalling a version republished there.
- After the publish, `publish.yml`'s `releases` job creates the GitHub Release of each tag on the release commit (`scripts/github-releases.ts`), without asking npm (the job runs only after `publish` succeeded, and npm takes a few minutes to show a new version): a framework release (`vX.Y.Z`) merges that version's entries from every package in the `fixed` group, each once and without the dependency bumps, and is marked Latest (those packages' own tags get no Release); a plugin, channel or auth provider gets its own section and is never Latest. Those Releases are the unified changelog the docs site reads, ordered by the commit their tag points to (a release's own tags share one: framework first, then the packages by name), with no date shown. A rerun creates only the missing ones, `--dry-run` prints what it would create.
- Then `publish.yml`'s `site` job builds the docs site (`apps/docs`) from the release commit, with its tags and its Releases (`RELEASES_REQUIRED=1`), and the `deploy-site` job deploys it to GitHub Pages: whenever the commit is a release (the `releases` job finds tags on it) and its publish and Releases succeeded, a rerun's included, whatever that run itself still had to publish. A dispatch from `main` with `deploy_site` (dry run or not) rebuilds it on its own, once the run's typecheck and tests pass; it builds `main`, which may document what isn't released yet. The two jobs stay apart: a deploy right after the upload, in one job, often finds no artifact (#452). When `deploy-site` fails, `gh run rerun <run> --failed` deploys the same build again. The repository's Pages source must be GitHub Actions (Settings → Pages), a one-time setting already in place.
- Packages ship their TypeScript source (Bun runs it) plus declarations in `dist/`, built only at publish time and never committed. Inside the repo a `@mercury-fw/*` import resolves to the source through the `mercury-fw-source` condition (shared tsconfig); an app's `tsc` reads `dist/*.d.ts` through `types`.

## Operational notes

- **An app runs via Docker, not on the host**: `mfw start` (`docker compose up -d --build`) is the normal workflow, not just deployment. The running service is headless (channels + crons, shuts down on SIGTERM); for an interactive session use the dev REPL: `mfw repl`. To run this repo's unreleased code, use a test bed app (`apps/testbed/README.md`): inside one, `bunx mfw` runs the app's own CLI, which is this repo's
- Full install/run/deploy commands live in [README.md](README.md) and the CLI's README, not duplicated here — this file covers stack and conventions only
- `OLLAMA_HOST` in dev points to `http://host.docker.internal:11434` (Ollama runs on the host, never inside the container)
- Bun executes `.ts` natively (transpiles at runtime, zero build step) — `tsconfig.json` has `noEmit: true` on purpose. `bun run typecheck` (`tsc --noEmit`) is the separate gate for type validation, which Bun doesn't do at runtime. `bun run test` from the repo root runs every workspace's suite through Turborepo; each package's tests live next to its code (a plugin's tests in its own package), so `bun test` inside one package runs just that package's
- **Base image is Debian (`oven/bun:1`), not Alpine — reopens D-13.** The CLI binaries are dynamically linked glibc binaries, not static. Verified twice (x86_64 and arm64 builds): Alpine's `gcompat` shim doesn't implement the full glibc resolver (`__res_init` missing) — the CLIs fail to run on Alpine even with `gcompat` installed, regardless of matching architecture. Confirmed the CLIs run natively on Debian with zero compatibility layer. Image size difference is small (~330MB base vs ~290MB Alpine) since the Bun runtime itself dominates the size, not the OS base — not worth the fragility of chasing partial glibc shims
- `apt-get upgrade` after `apt-get update` in the Dockerfile applies security patches already available in the Debian repos but not yet baked into the base image; some CVEs in `oven/bun:1` currently have no fix published yet (e.g. in `libsqlite3`, `ncurses`, `perl-base`) — checked with `trivy image` (offline scanner via `brew install trivy`, no login required unlike `docker scout`), not exploitable through anything Mercury actually uses
- **Don't `RUN chown -R` on a directory across a separate layer from where its files were created** — it duplicates all that data in the new layer (observed: +65MB for a chown that touched already-copied `node_modules`). Use `COPY --chown=user:group` on each copy, and append `&& chown -R user:group <dir>` to the same `RUN` that creates the files (e.g. `bun install`), not a separate step
- `env_file: - path: .env / required: false` in compose prevents `docker compose config` from failing when `.env` doesn't exist yet (only `.env.example` is versioned)
- **Wiki vault and Qdrant maintenance**: `mfw vault <command>` and `mfw qdrant <list|read>`, the wiki's and store-qdrant's own commands (`mercury.commands`, `runsIn: container`). The vault and Qdrant's data are Docker named volumes, not host paths, so both run in a one-off `docker compose run --rm -T mercury` container, executing the packages' scripts by path (`bun node_modules/@mercury-fw/wiki/vault-cli.ts`, `bun node_modules/@mercury-fw/store-qdrant/qdrant-cli.ts`), not as package bins: the image runs `bun install` before copying the sources, and Bun doesn't link a bin whose file isn't there yet. Vault commands: `list`, `read <path>`, `grep <pattern>` (case-insensitive; paths are always vault-relative, including the leading `curated/` — matches what `list` prints), `write-curated <curated/...path.md> [--author NAME]`, `write-raw <raw/...path.md>` (body read from stdin; over 64 KiB refused), `review list|show|accept|reject <id>` (the entries the nightly passes leave in `review/` for a person to decide), `lock|unlock <curated/...path.md>`. Thin routing only, reusing `wiki-note.ts`/`vault-init.ts` as-is. Deliberately does not expose `writeInferredNote`: that writer is reserved for the deterministic consolidation engine (see its own docstring), a manual CLI writing "agent-sourced" notes by hand would defeat that guarantee. `mfw qdrant` is read-only.

## Hard-won conventions

- **An unhandled rejection in an un-awaited async loop kills the whole process**, not just the feature it belongs to — every channel/poller's loop body must be wrapped in try/catch and log on failure, never let one bad tick take down the rest of Mercury (observed live: a Google Chat discovery failure took the terminal REPL down with it, since both run in the same process)
- **A long-running spawned process must surface its own exit code and stderr** — a process that dies on its own, silently, is indistinguishable from a clean exit unless you check; whatever the caller awaits has to fail when the exit wasn't caused by the caller's own abort signal, or the feature that spawned it just disappears with no error anywhere (observed live). Nothing spawns a long-running process today — `runCli` is one-shot — but this applies again the moment something does
- **Exit 0 with non-JSON stdout is success, not a parse failure** (`runCli`) — `--help` output is exactly this shape; treating it as an error sent a model into a confused retry spiral on every session that started with `--help` discovery
- **`readline`'s `output` option (needed for arrow-key/history support) must be gated on `stdin.isTTY` alone, not on whether `io.input` was injected** — passing it against a non-TTY-but-real stdin (e.g. a piped exec session) breaks normal input; passing it against a fully detached/closed stdin (a backgrounded container) crashes the process outright
- **A Pub/Sub topic shared across multiple subscriptions delivers every message to every subscriber** — there's no built-in "this subscription only gets its own events" behavior; a per-space pull-subscription *name* is bookkeeping, not isolation. Application code must filter by the event's actual target, or rely on a subscription-level message filter set at creation time (not yet exposed by the CLI)
- **A Google Chat Cards v2 section's `collapsible` state is client-side only and resets to collapsed on every `spaces.messages.patch`** — confirmed live. Harmless for a card patched exactly twice (loading, then done); broken for one patched repeatedly while streaming, since expanding it mid-stream just snaps shut on the next patch. Don't try to preserve the user's own expand/collapse choice across an in-flight PATCH sequence: patch once, at the end, instead. A section with zero widgets also renders as a near-empty grey sliver, not a visible title — every section needs at least one widget
- **Google Chat's `CARD_CLICKED` event returns the clicked button's declared `onClick.action.function` back as `action.actionMethodName`, not `action.function`** — confirmed live. `function` is never actually populated on the way in, even though it's the field name used on the way out. Relevant only if a future feature adds real interactive buttons again; none are in use as of this pass
- **Ollama's `/api/generate`/`/api/chat` streaming endpoints expose no intermediate loading/prefill event** — checked against the API docs. `load_duration`/`prompt_eval_duration`/`eval_duration` only appear in the final, non-streamed response object, so there's nothing to hook into for a more granular status during that gap, only a single opaque wait for the first real token
- **A post-hoc modification that can REPLACE (not just append to) already-streamed text breaks any code assuming the final result only ever extends what was streamed** — confirmed live: `terminal.ts`'s `result.slice(streamedText.length)` optimization was safe as long as only `spliceFormattedLists` ever appended to the model's text; it produced garbled output once issue-list correction (`turn-runner.ts`) could replace the text outright instead. Check `result.startsWith(streamedText)` before assuming a slice is safe — fall back to printing the full result, clearly marked, when it isn't
- **`sink.onToolStart`/`onToolFinish` (`TurnSink`) accept any caller with its own correlation id, not just real tool execution** — already true before this was ever exercised beyond `buildTools`, confirmed as a real, reusable pattern when issue-list correction's status indicator reused the exact same mechanism with zero changes to either provider. A new "is this thing in flight" status doesn't need a new `TurnSink` field by default — check whether this pair already covers it first

## **IMPORTANT**

Never add Co-Authored-By lines to commits

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

