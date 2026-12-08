# Utils

Helpers for a [Mercury](https://github.com/lucabro81/mercury-fw) plugin that wraps a command-line tool: downloading the tool's pinned binary when the plugin installs, reading the login the plugin declares, and the id the tool knows a person by. A plugin built from `mfw plugin create cli` uses the first two out of the box; Mercury's own command-line plugins (Jira, Confluence, Bitbucket, ZITADEL, Atlassian admin) and the [CLI engine](../cli-engine) do too. It moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/your-plugins/libraries/utils/).

## Contents

- [Adding it](#adding-it)
- [The pinned binary](#the-pinned-binary)
- [The login a plugin declares](#the-login-a-plugin-declares)
- [A person's id for the tool](#a-persons-id-for-the-tool)

## Adding it

`mfw plugin create cli <name>` writes a plugin that already depends on it. By hand, in the plugin's package:

```bash
bun add @mercury-fw/utils
```

The whole layout of a command-line plugin, where these pieces go, is in [Writing a plugin](https://lucabro81.github.io/mercury-fw/your-plugins/writing-plugins/). Every export is in [utils' reference](https://lucabro81.github.io/mercury-fw/reference/api/libs/utils/).

## The pinned binary

The plugin pins the tool in its `package.json`, as data:

```json
"mercury": {
  "cliBinary": { "repo": "acme/acme-cli", "crate": "acme", "version": "1.2.3" }
},
"scripts": { "postinstall": "bun run scripts/install-acme-cli.ts" }
```

and its postinstall downloads it into the package's `bin/`:

```ts title="scripts/install-acme-cli.ts"
import { downloadPinnedBinary } from "@mercury-fw/utils";
import pkg from "../package.json";

await downloadPinnedBinary(pkg, import.meta.url);
```

`downloadPinnedBinary` reads the pin (`readPinnedBinary`, which fails loudly on a missing or malformed one), picks the asset for the machine it runs on (`resolvePlatform`: `linux-x86_64`, `linux-arm64` or `macos-arm64`; anything else fails rather than fetching a file that isn't there), and downloads `https://github.com/<repo>/releases/download/<crate>-v<version>/<crate>-<platform>` (`binaryAssetUrl`). The version is pinned, never "latest": two builds weeks apart get the same binary, and moving to a new one is a change to the plugin, with whatever its allowlist and skill need.

Bun runs the postinstall only for a package the app trusts, so the app lists the plugin in `trustedDependencies`, and the app's image puts the binary on the PATH. Since the binary is for the machine the install runs on, an image for a server is built for the server's platform.

## The login a plugin declares

Where the tool keeps its login, and the commands that set it up and check it, are declared in the plugin's `package.json`:

```json
"mercury": {
  "cliCredentials": { "folder": "acme-cli", "setup": ["acme", "init"], "check": ["acme", "doctor"] }
}
```

`readCliCredentials(pkg)` reads and checks that declaration (a malformed one throws, so a typo surfaces instead of leaving the tool without its login): it's what `mfw credentials setup|check|reset` run in the app's container, keeping the login on a volume. A plugin's test checks its own declaration with it:

```ts
import { readCliCredentials } from "@mercury-fw/utils";
import pkg from "./package.json" with { type: "json" };

expect(readCliCredentials(pkg)).toEqual({ name: "acme-cli", path: ".config/acme-cli", setup: ["acme", "init"], check: ["acme", "doctor"] });
```

`appCliCredentials(appDir)` collects every declaration among an app's dependencies, and `volumePath` maps a login's folder onto the credentials volume: both are for Mercury's own tooling more than for a plugin.

## A person's id for the tool

A tool that keeps one login per person (`actsAs: "person"`) gets the person as `--user <id>`. `cliUserId(key)` turns Mercury's key for a person (`<provider>:<id>`) into that id: the key itself when the tool accepts it (`static:alice`), otherwise the provider and part of the key's SHA-256, since an id with capitals, `/` or more than 64 characters is refused and lowering capitals would merge two people.
