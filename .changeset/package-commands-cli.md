---
"@mercury-fw/cli": minor
---

- packages add `mfw` commands: `mercury.commands` in their `package.json` (`script`, `description`, `runsIn: "host" | "container"`), read from the app's dependencies and devDependencies, its own plugins included
- `mfw` hands a package's command everything typed after its name; a `host` command runs from the current folder with `MFW_APP_DIR` set to the app's folder
- `mfw --help` lists them under "Commands from the app's packages"; `mfw <command> --help` runs on the host, never in a container
- a malformed declaration, one of `mfw`'s own names, a name two packages declare, or a `container` command from a devDependency stops every `mfw` command in the app, listing the problems
- an unknown command names the app's dependencies not installed yet
- `mfw vault`, `mfw qdrant` and `mfw google-chat` now come from `@mercury-fw/wiki`, `@mercury-fw/store-qdrant` and `@mercury-fw/channel-google-chat`
- **Breaking:** `mfw memory` is `mfw qdrant`, same subcommands
- **Migration:** for `mfw google-chat set-key`, update `@mercury-fw/channel-google-chat` to 0.14.0 or later
