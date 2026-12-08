# CLI engine

For a [Mercury](https://github.com/lucabro81/mercury-fw) plugin that gives the agent a command-line tool (Jira's `jira`, Bitbucket's `bitbucket`): the model writes a command as text, and this library turns it into the program's arguments on its own, without a shell, runs it only when the plugin's allowlist names it, and stages the commands the allowlist marks as needing confirmation behind a one-time token instead of running them. Every command-line plugin of Mercury's is built on it, and it moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/your-plugins/libraries/cli-engine/).

## Contents

- [Adding it](#adding-it)
- [The allowlist](#the-allowlist)
- [What it never does](#what-it-never-does)
- [Building the tool](#building-the-tool)
- [People's logins](#peoples-logins)

## Adding it

`mfw plugin create cli <name>` writes a plugin already wired to it, with an allowlist to fill in, the program's pinned download and the tests ([Your first plugin](https://lucabro81.github.io/mercury-fw/your-plugins/local-plugin/)). By hand, in the plugin's package:

```bash
bun add @mercury-fw/cli-engine
```

The program itself comes with the plugin: its version pinned in the plugin's `package.json` and downloaded when the plugin installs, with [the utils library](../utils). [Writing a plugin](https://lucabro81.github.io/mercury-fw/your-plugins/writing-plugins/) has the whole layout of such a package.

## The allowlist

A JSON file the plugin ships next to its code, written by whoever maintains the plugin, never by the model:

```json
{
  "binary": "bitbucket",
  "minVersion": "2.0.0",
  "commands": [
    { "prefix": ["pr", "list"], "confirm": false, "mutating": false },
    { "prefix": ["pr", "merge"], "confirm": true, "mutating": true }
  ],
  "globalFlags": [{ "flag": "--select", "takesValue": true }]
}
```

- `binary` is the program's name on the PATH.
- `commands` are what the model may run. A command runs when its arguments, global flags left out, start with one of the `prefix`es; anything else is refused, and the model is told which prefixes exist. `--help` always runs.
- `confirm: true` stages the command instead of running it: the person gets a token (a button on Google Chat) and the command runs only once the token comes back ([Confirmations](https://lucabro81.github.io/mercury-fw/concepts/confirmations/)). `mutating` says the command changes something on the service, with or without a confirmation.
- `globalFlags` are the flags the program takes before any command (`takesValue` when one is followed by a value), skipped when matching a prefix.
- `minVersion`, when there, records the oldest version of the program the plugin works with; `checkCliVersion` compares it with the installed program's, for a plugin that wants to check.

Every level of the file is checked strictly when the plugin loads (`parseCliConfig`): a misspelled field fails, it isn't ignored, and a plugin whose allowlist doesn't load gives the model no tool.

## What it never does

It never runs a shell. The command the model writes is split into arguments by the library itself (`parseCommand`), and pipes, redirects, `;`, `&&`, substitutions and the like are refused before anything runs. The program is spawned with that argument list (`runCli`), so nothing the model writes is interpreted by a shell, and only the binary the allowlist names can start. A command that exits 0 with output that isn't JSON (a `--help`) counts as success.

## Building the tool

In the plugin's `build`, the allowlist is checked, then each session gets the tool that runs commands, with the session's way to stage a confirmation and its texts:

```ts
import { createCliStatusDescriber, createCliTool, parseCliConfig, runCli } from "@mercury-fw/cli-engine";
import rawConfig from "./acme.json";

build: (ctx) => {
  const loaded = parseCliConfig(rawConfig);
  if (!loaded.ok) {
    ctx.log(`acme: the allowlist failed to load, no tool: ${loaded.reason}`);
    return {};
  }
  const configs = { [loaded.binary]: loaded.config };
  const describe = createCliStatusDescriber(configs, {});
  return {
    sessionTools: (sctx) => {
      const { runCommand } = createCliTool(runCli, configs, { stageConfirmation: sctx.stageConfirmation, t: sctx.t });
      return { acmeCommand: runCommand };
    },
    toolStatusDescribers: {
      acmeCommand: (input, t) => describe((input as { command: string }).command, t),
    },
  };
},
```

`createCliStatusDescriber` writes the status line a person sees while a command runs, in their language. A plugin that hands lists over to the person (Jira's issues) passes a post-processor to `createCliTool` that turns the program's output into a display. The generated reference lists every export: [cli-engine's reference](https://lucabro81.github.io/mercury-fw/reference/api/libs/cli-engine/).

## People's logins

A program each person logs in to (`actsAs: "person"`) runs with that person's login, kept by the program in a folder per person. A command that exits with `CLI_NOT_LOGGED_IN_EXIT_CODE` means the person isn't logged in yet, and the channel shows them a link. `createCliPersonLogin` is that login, through the program: `start` gets the link the person opens from the program, `complete` finishes the login with the code the service sends back. The folder and the commands that set a login up are declared in the plugin's `package.json` (`mercury.cliCredentials`), read with [the utils library](../utils); [Jira's plugin](../../tools/plugin-jira) is a complete example.
