# @mercury-fw/cli-engine

## 0.87.0

### Patch Changes

- Updated dependencies [d005d50]
  - @mercury-fw/plugin-types@0.87.0
  - @mercury-fw/utils@0.87.0

## 0.86.0

### Patch Changes

- Updated dependencies [c966789]
  - @mercury-fw/plugin-types@0.86.0
  - @mercury-fw/utils@0.86.0

## 0.85.0

### Patch Changes

- @mercury-fw/plugin-types@0.85.0
- @mercury-fw/utils@0.85.0

## 0.84.0

### Patch Changes

- @mercury-fw/plugin-types@0.84.0
- @mercury-fw/utils@0.84.0

## 0.83.0

### Patch Changes

- @mercury-fw/plugin-types@0.83.0
- @mercury-fw/utils@0.83.0

## 0.82.4

### Patch Changes

- @mercury-fw/plugin-types@0.82.4
- @mercury-fw/utils@0.82.4

## 0.82.3

### Patch Changes

- f5b69cf: - README: the allowlist file, the parsing without a shell, building the tool and people's logins, for a first plugin; also its page on the docs site, with a generated reference
  - `package.json`: a `description`
- Updated dependencies [f5b69cf]
  - @mercury-fw/utils@0.82.3
  - @mercury-fw/plugin-types@0.82.3

## 0.82.2

### Patch Changes

- @mercury-fw/plugin-types@0.82.2
- @mercury-fw/utils@0.82.2

## 0.82.1

### Patch Changes

- @mercury-fw/plugin-types@0.82.1
- @mercury-fw/utils@0.82.1

## 0.82.0

### Patch Changes

- @mercury-fw/plugin-types@0.82.0
- @mercury-fw/utils@0.82.0

## 0.81.0

### Patch Changes

- @mercury-fw/plugin-types@0.81.0
- @mercury-fw/utils@0.81.0

## 0.80.0

### Patch Changes

- @mercury-fw/plugin-types@0.80.0
- @mercury-fw/utils@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/plugin-types@0.79.2
- @mercury-fw/utils@0.79.2

## 0.79.1

### Patch Changes

- @mercury-fw/plugin-types@0.79.1
- @mercury-fw/utils@0.79.1

## 0.79.0

### Patch Changes

- Updated dependencies [7faedea]
  - @mercury-fw/plugin-types@0.79.0
  - @mercury-fw/utils@0.79.0

## 0.78.0

### Patch Changes

- Updated dependencies [c3853f8]
  - @mercury-fw/plugin-types@0.78.0
  - @mercury-fw/utils@0.78.0

## 0.77.0

### Patch Changes

- @mercury-fw/plugin-types@0.77.0
- @mercury-fw/utils@0.77.0

## 0.76.0

### Patch Changes

- Updated dependencies [6534831]
  - @mercury-fw/plugin-types@0.76.0
  - @mercury-fw/utils@0.76.0

## 0.75.0

### Patch Changes

- Updated dependencies [21716af]
- Updated dependencies [4d0c1ed]
- Updated dependencies [bf7b7f3]
  - @mercury-fw/plugin-types@0.75.0
  - @mercury-fw/utils@0.75.0

## 0.74.0

### Patch Changes

- Updated dependencies [9c78729]
- Updated dependencies [52c8130]
- Updated dependencies [c7a0a56]
  - @mercury-fw/plugin-types@0.74.0
  - @mercury-fw/utils@0.74.0

## 0.73.0

### Patch Changes

- Updated dependencies [a8e2fe9]
- Updated dependencies [4a00b0c]
- Updated dependencies [40fde6b]
  - @mercury-fw/plugin-types@0.73.0
  - @mercury-fw/utils@0.73.0

## 0.72.0

### Patch Changes

- @mercury-fw/plugin-types@0.72.0
- @mercury-fw/utils@0.72.0

## 0.71.0

### Minor Changes

- 2b08f7e: - `formatterPlugin` renders the `display` of every tool a plugin contributes, typed tools included (`{ ok: true, …, display }`)
  - formatter rule `{ item, empty?, always: true }`: that kind is shown after the answer without `present`, the model gets `shown: true` next to its `displayRef`
  - `ToolDisplay.always`
  - the core strips `display` from every plugin tool's result and stashes it, a typed tool's too
  - stashed list labels: the tool name, its input and the item count
  - a failed or cancelled turn's displays are no longer appended to the next answer
  - `present` is offered with any plugin tool
  - **Breaking:** `createCliTool` no longer takes `stashDisplay` and returns the post-processor's `display` as it is: drop the option
  - **Breaking:** a hand-written `DisplayHandler` returns `{ text, always? }` instead of a string: wrap the text

### Patch Changes

- Updated dependencies [2b08f7e]
  - @mercury-fw/plugin-types@0.71.0
  - @mercury-fw/utils@0.71.0

## 0.70.0

### Patch Changes

- @mercury-fw/plugin-types@0.70.0
- @mercury-fw/utils@0.70.0

## 0.69.0

### Patch Changes

- @mercury-fw/plugin-types@0.69.0
- @mercury-fw/utils@0.69.0

## 0.68.0

### Patch Changes

- @mercury-fw/plugin-types@0.68.0
- @mercury-fw/utils@0.68.0

## 0.67.0

### Patch Changes

- @mercury-fw/plugin-types@0.67.0
- @mercury-fw/utils@0.67.0

## 0.66.0

### Patch Changes

- @mercury-fw/plugin-types@0.66.0
- @mercury-fw/utils@0.66.0

## 0.65.1

### Patch Changes

- @mercury-fw/plugin-types@0.65.1
- @mercury-fw/utils@0.65.1

## 0.65.0

### Patch Changes

- @mercury-fw/plugin-types@0.65.0
- @mercury-fw/utils@0.65.0

## 0.64.0

### Patch Changes

- @mercury-fw/plugin-types@0.64.0
- @mercury-fw/utils@0.64.0

## 0.63.0

### Patch Changes

- @mercury-fw/plugin-types@0.63.0
- @mercury-fw/utils@0.63.0

## 0.62.0

### Patch Changes

- @mercury-fw/plugin-types@0.62.0
- @mercury-fw/utils@0.62.0

## 0.61.0

### Patch Changes

- @mercury-fw/plugin-types@0.61.0
- @mercury-fw/utils@0.61.0

## 0.60.0

### Patch Changes

- @mercury-fw/plugin-types@0.60.0
- @mercury-fw/utils@0.60.0

## 0.59.2

### Patch Changes

- f631dd5: README: a link to the package's page on Mercury's documentation site (https://lucabro81.github.io/mercury-fw/), published from this release on. The HTTP channel's README points to the HTTP API reference there, and the core's memory section to the page that explains it.
- Updated dependencies [f631dd5]
  - @mercury-fw/utils@0.59.2
  - @mercury-fw/plugin-types@0.59.2

## 0.59.1

### Patch Changes

- @mercury-fw/plugin-types@0.59.1
- @mercury-fw/utils@0.59.1

## 0.59.0

### Patch Changes

- @mercury-fw/plugin-types@0.59.0
- @mercury-fw/utils@0.59.0

## 0.58.0

### Patch Changes

- @mercury-fw/plugin-types@0.58.0
- @mercury-fw/utils@0.58.0

## 0.57.0

### Patch Changes

- @mercury-fw/plugin-types@0.57.0
- @mercury-fw/utils@0.57.0

## 0.56.0

### Patch Changes

- @mercury-fw/plugin-types@0.56.0
- @mercury-fw/utils@0.56.0

## 0.55.0

### Patch Changes

- Updated dependencies [eac72fa]
  - @mercury-fw/plugin-types@0.55.0
  - @mercury-fw/utils@0.55.0

## 0.54.0

### Minor Changes

- 5015642: The plugins' texts a person sees come out in their language, like the core's. Plugin contract version 5:

  - A plugin declares its texts in English in `messages`, every key under its own name (`web-search.choice.once`); the core refuses a plugin with a key outside it (and a plugin named `core` or `app`, whose keys are the core's and the app's), and the app's language files translate them. The startup log names the missing keys of the plugins too.
  - While a turn runs, a plugin gets the texts of its person as `t`: in `SessionToolContext.t`, as the second argument of a status describer (`toolStatusDescribers`, `StatusDescriber`), the third of a post-processor (`CliPostProcessor`), and in a post-turn guard, whose `statusLabel` is now `(t) => string` and whose `run` gets `t` as its third argument. `Messages`, `Params` and `Translate` are part of the contract.
  - The default status line of a CLI command is the core's `core.status.command` ("Running jira issue search"), `core.status.command-bare` without a subcommand ("Running jira"), and an unreadable command's is `core.status.command-unknown`. `createCliTool` (`@mercury-fw/cli-engine`) takes the turn's `t` among its options, handed to the post-processor: a CLI plugin passes `sctx.t`; `createCliStatusDescriber`'s describer takes it as its second argument.
  - The formatter hands a rule `t` as its second argument, and an `empty` text can be `(t) => string`; existing rules keep working as they are. An app's own texts go under `app.`, in its `locales/en.json`, which declares them (the startup log no longer lists them as unknown); `mfw create` writes the Jira rule's empty text as `app.jira.no-issues`.
  - Web search: the two choices ("Only this time", "Always for \<host\>"), the status lines and the sources heading ("Sources") are `web-search.*` texts, English by default; a list of sources the model writes under the heading in the person's language, or the English one, is still replaced by the plugin's.

  The first-party plugins released with this change are written for contract 5 and need the core released with it: an older core skips them and says why in the log. A plugin written for contract 4 isn't loaded by this core either, and the log says why: rebuild it against `PLUGIN_API_VERSION` 5 (a status describer, a guard's `statusLabel` and `run`, a post-processor take the new `t`). An app that wants the web search and status lines back in Italian adds their keys to `locales/it.json` (the log lists the missing ones at startup).

### Patch Changes

- Updated dependencies [5015642]
  - @mercury-fw/plugin-types@0.54.0
  - @mercury-fw/utils@0.54.0

## 0.53.2

### Patch Changes

- @mercury-fw/plugin-types@0.53.2
- @mercury-fw/utils@0.53.2

## 0.53.1

### Patch Changes

- @mercury-fw/plugin-types@0.53.1
- @mercury-fw/utils@0.53.1

## 0.53.0

### Patch Changes

- Updated dependencies [56e4ed5]
- Updated dependencies [c83b129]
  - @mercury-fw/plugin-types@0.53.0
  - @mercury-fw/utils@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [678c1cc]
  - @mercury-fw/plugin-types@0.52.0
  - @mercury-fw/utils@0.52.0

## 0.51.0

### Patch Changes

- Updated dependencies [b2f8cfb]
  - @mercury-fw/plugin-types@0.51.0
  - @mercury-fw/utils@0.51.0

## 0.50.4

### Patch Changes

- @mercury-fw/plugin-types@0.50.4
- @mercury-fw/utils@0.50.4

## 0.50.3

### Patch Changes

- @mercury-fw/plugin-types@0.50.3
- @mercury-fw/utils@0.50.3

## 0.50.2

### Patch Changes

- @mercury-fw/plugin-types@0.50.2
- @mercury-fw/utils@0.50.2

## 0.50.1

### Patch Changes

- @mercury-fw/plugin-types@0.50.1
- @mercury-fw/utils@0.50.1

## 0.50.0

### Minor Changes

- ae495c7: - The model is told, at the end of every prompt, which lists it already showed in the conversation: each one's ref and the command that built it, never the list itself. It can show one again with `present`, or run the command again for fresh data, instead of retyping it from memory.
  - A list shown in a conversation stays available for `present` as long as the conversation, previously five minutes, at most the ten most recent per conversation.
  - `stashDisplay` takes an optional label, and the cli-engine passes the command that built the list with its number of items.
  - The jira skill points to the lists already shown, and keeps a new search for fresh data.

### Patch Changes

- Updated dependencies [ae495c7]
  - @mercury-fw/plugin-types@0.50.0
  - @mercury-fw/utils@0.50.0

## 0.49.1

### Patch Changes

- @mercury-fw/plugin-types@0.49.1
- @mercury-fw/utils@0.49.1

## 0.49.0

### Patch Changes

- @mercury-fw/plugin-types@0.49.0
- @mercury-fw/utils@0.49.0

## 0.48.0

### Minor Changes

- 62bb3a3: - `persona.name` is the assistant's name, Mercury when left out. A name that's blank, longer than 40 characters or on more than one line stops the app at startup.
  - Every text the model reads refers to the name as `{{assistant}}`, and the core puts the persona's name there: the persona's identity and tone, the system prompt, plugin fragments, skills and tool descriptions. The model no longer takes "Mercury" for its own name when the app calls its assistant something else.
  - Where the one acting is the system around the model, the texts say "the system" or "this instance" instead of Mercury: the wiki tools, the cli-engine's errors, the jira skill and its issue lists.
  - Plugins get `assistantName` in their `build()` context, and channels in their runtime context, for texts they build while running. The login messages, the linking reply and the HTTP login page name the assistant that way.
  - The tools a person runs as the assistant itself are `<tool>AsSelf`, previously `<tool>AsMercury`. The `mercury.act-as-self` roles are unchanged.
  - `mfw create` writes the assistant's name as `persona.name`, with `persona/identity.md` and `persona/tone.md` referring to it. An existing app keeps working as it is: to rename its assistant everywhere, add `name` to its persona and write `{{assistant}}` in its persona files.

### Patch Changes

- Updated dependencies [62bb3a3]
  - @mercury-fw/plugin-types@0.48.0
  - @mercury-fw/utils@0.48.0

## 0.47.1

### Patch Changes

- @mercury-fw/plugin-types@0.47.1
- @mercury-fw/utils@0.47.1

## 0.47.0

### Patch Changes

- @mercury-fw/plugin-types@0.47.0
- @mercury-fw/utils@0.47.0

## 0.46.1

### Patch Changes

- @mercury-fw/plugin-types@0.46.1
- @mercury-fw/utils@0.46.1

## 0.46.0

### Patch Changes

- @mercury-fw/plugin-types@0.46.0
- @mercury-fw/utils@0.46.0

## 0.45.0

### Patch Changes

- @mercury-fw/plugin-types@0.45.0
- @mercury-fw/utils@0.45.0

## 0.44.1

### Patch Changes

- @mercury-fw/plugin-types@0.44.1
- @mercury-fw/utils@0.44.1

## 0.44.0

### Patch Changes

- @mercury-fw/plugin-types@0.44.0
- @mercury-fw/utils@0.44.0

## 0.43.0

### Patch Changes

- @mercury-fw/plugin-types@0.43.0
- @mercury-fw/utils@0.43.0

## 0.42.0

### Patch Changes

- @mercury-fw/plugin-types@0.42.0
- @mercury-fw/utils@0.42.0

## 0.41.0

### Patch Changes

- @mercury-fw/plugin-types@0.41.0
- @mercury-fw/utils@0.41.0

## 0.40.0

### Minor Changes

- 0739f77: A plugin acts as the person Mercury is talking to, who logs in to the service through Mercury.

  - Plugin contract version 4: a plugin declares `actsAs: "person" | "mercury"`, and one acting as the person contributes a `login`; its tools get the turn's `person` and `requireLogin` in their context.
  - A person is offered only the plugins acting as the person: their prompt fragments, skills and tools. A plugin acting as Mercury, or declaring nothing, is offered on the terminal only until people can be allowed to make Mercury act as itself; the startup log names it.
  - `createCliTool` adds `--user` with the person's id to every command, staged confirmations included, and when the CLI exits with code 3 (not logged in) returns their login instead. `createCliPersonLogin` builds a plugin's `login` on a CLI's two-step remote login. A failed `runCli` carries `exitCode`.
  - Channel contract version 4: channels get `logins` (`accept` a callback URL, `complete` a login) and `detectLoginRequired`.
  - The HTTP channel, with `HTTP_SURFACE_PUBLIC_URL` set, streams a `login` event with the link to open and takes the person back at `GET /login/callback`, public and protected by the single-use state.
  - `mercury.cliCredentials` can declare `userSetup`, run by `mfw credentials setup <plugin> --user-app`: the app people log in through, set up without logging anyone in.
  - plugin-jira and plugin-bitbucket act as the person, on CLIs 2.3.0: set up their people's app with `--user-app` and register `<HTTP_SURFACE_PUBLIC_URL>/login/callback` on it. Jira's skill now says `currentUser()` is the person.
  - plugin-atlassian-admin acts as Mercury, on CLI 0.2.0, whose `init` asks for the key without echoing it: until permissions exist it's available on the terminal only.
  - A third-party plugin needs `apiVersion: 4` to load, and `actsAs: "person"` with a `login` to be offered to people.

### Patch Changes

- Updated dependencies [0739f77]
  - @mercury-fw/plugin-types@0.40.0
  - @mercury-fw/utils@0.40.0

## 0.39.0

### Minor Changes

- 881835c: A CLI's login is set up inside the app's container, no longer carried in the env file.

  - A plugin declares in `mercury.cliCredentials` the commands that set its CLI's login up (`setup`, required), check it (`check`) and log an identity out (`logout`), each a binary followed by its arguments.
  - `mfw credentials setup <plugin>` runs the declared setup in a one-off container on your terminal, so the CLI writes its login straight onto the credentials volume; `mfw credentials check <plugin>` runs the declared check.
  - `mfw credentials reset <plugin> [--user <key>]` runs the declared logout, of the identity Mercury runs as or of one person, instead of deleting the CLI's folder.
  - `mfw credentials set` is removed, and the core no longer unpacks `*_CONFIG_TAR_B64` variables at startup: it reports a declared login that isn't set up yet, and still links a login kept outside `~/.config` to the volume.
  - A command the model writes with `--user` is refused: which person a CLI acts as is never the model's to pick.
  - `cliUserId` (`@mercury-fw/utils`) maps a user key to the id a CLI knows a person by.
  - plugin-jira and plugin-bitbucket pin their CLIs at 2.1.0, which keep the service identity and each person apart and refuse the old login folder. After updating, remove the plugin's `*_CONFIG_TAR_B64` line from the env file and run `mfw credentials setup` once; on Jira, Mercury now runs as an Atlassian Service Account.
  - plugin-atlassian-admin keeps its CLI at 0.1.2, whose `init` doesn't prompt for the organization key: until it does, write the key from `mfw shell` with `atlassian-admin init --api-key <KEY> --org-id <ORG_ID>` (the plugin's README says so).

### Patch Changes

- @mercury-fw/plugin-types@0.39.0

## 0.38.1

### Patch Changes

- @mercury-fw/plugin-types@0.38.1

## 0.38.0

### Patch Changes

- @mercury-fw/plugin-types@0.38.0

## 0.37.0

### Patch Changes

- @mercury-fw/plugin-types@0.37.0

## 0.36.0

### Patch Changes

- @mercury-fw/plugin-types@0.36.0

## 0.35.0

### Patch Changes

- @mercury-fw/plugin-types@0.35.0

## 0.34.0

### Patch Changes

- @mercury-fw/plugin-types@0.34.0

## 0.33.0

### Patch Changes

- @mercury-fw/plugin-types@0.33.0

## 0.32.0

### Patch Changes

- @mercury-fw/plugin-types@0.32.0

## 0.31.1

### Patch Changes

- @mercury-fw/plugin-types@0.31.1

## 0.31.0

### Patch Changes

- @mercury-fw/plugin-types@0.31.0

## 0.30.0

### Patch Changes

- @mercury-fw/plugin-types@0.30.0

## 0.29.4

### Patch Changes

- @mercury-fw/plugin-types@0.29.4

## 0.29.3

### Patch Changes

- @mercury-fw/plugin-types@0.29.3

## 0.29.2

### Patch Changes

- @mercury-fw/plugin-types@0.29.2

## 0.29.1

### Patch Changes

- @mercury-fw/plugin-types@0.29.1

## 0.29.0

### Patch Changes

- @mercury-fw/plugin-types@0.29.0

## 0.28.4

### Patch Changes

- @mercury-fw/plugin-types@0.28.4

## 0.28.3

### Patch Changes

- @mercury-fw/plugin-types@0.28.3

## 0.28.2

### Patch Changes

- @mercury-fw/plugin-types@0.28.2

## 0.28.1

### Patch Changes

- @mercury-fw/plugin-types@0.28.1

## 0.28.0

### Patch Changes

- @mercury-fw/plugin-types@0.28.0

## 0.27.1

### Patch Changes

- @mercury-fw/plugin-types@0.27.1

## 0.27.0

### Patch Changes

- @mercury-fw/plugin-types@0.27.0

## 0.26.0

### Patch Changes

- @mercury-fw/plugin-types@0.26.0

## 0.25.1

### Patch Changes

- @mercury-fw/plugin-types@0.25.1

## 0.25.0

### Patch Changes

- @mercury-fw/plugin-types@0.25.0
