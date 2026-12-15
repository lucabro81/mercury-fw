---
title: Upgrading
description: Moving an app to a new Mercury, what to read in the changelog before you do, and going back when something breaks.
sidebar:
  order: 2
---

An app depends on Mercury the way it depends on any npm package: through version ranges in its `package.json`.
Upgrading is moving those ranges, doing what the changelog says the new version needs, and shipping a new image.
Going back is starting the previous image.

## What has a version

- **The framework** is one version for a whole group of packages that always move together: the core, the
  contracts, the CLI, the memory plugins, the stores, the trace sink, the formatter, the model bench (one version such as `0.82.2`, tagged `v0.82.2`).
- **Plugins, channels and auth providers** have a version of their own (`@mercury-fw/plugin-jira` moves on its own numbers), and
  say which framework versions they work with. A plugin written for a contract the app's core doesn't take is left
  out when the app starts, and the log says why. A suite for the model bench has its plugin's version
  (`@mercury-fw/bench-jira` the one of `@mercury-fw/plugin-jira`).

The site's [Changelog](../../changelog/) lists every release, the framework's and each package's.

## Moving the ranges

`mfw create` writes caret ranges (`"@mercury-fw/core": "^0.82.2"`), and while Mercury is at `0.x` a caret never
crosses a minor: `^0.82.2` takes `0.82.3`, not `0.83.0`. So:

- **a patch** (`0.82.2` → `0.82.3`) comes with `bun update` in the app's folder;
- **a minor** (`0.82` → `0.83`) means raising the ranges by hand in `package.json`: every framework package
  (core, the memory plugins, the stores, the formatter, the CLI and the model bench among the devDependencies) to the new
  version, and each plugin or channel to the release that goes with it. The app's own plugins under `plugins/` depend on
  `@mercury-fw/kit`: raise theirs too.

Then:

```bash
bun install
bun update @mercury-fw/plugin-types @mercury-fw/channel-types
```

The second line matters: the contracts are peer dependencies of the plugins and channels, and without it the
lockfile can keep an older copy of them next to the new one. `bun.lock` should then hold one
`@mercury-fw/plugin-types@` entry and one `@mercury-fw/channel-types@` entry.

The global `mfw` is separate: `mfw upgrade` updates it, and inside an app a global `mfw` of another version hands
every command over to the app's own anyway.

## What the changelog asks

Read the changelog of every version between the old one and the new one, the framework's and each package's. Most
entries need nothing from you. Two kinds do:

- **Breaking**: something the app uses changed. The entry says what, and how to adapt.
- **Migration**: what `mfw create` writes changed (the config, the Dockerfile, the compose file, the env example),
  and an existing app doesn't get it by itself. The entry lists the steps: apply them by hand, in order.

Data the agent keeps moves by itself: when a new version keeps something in a new place or shape, it moves it when
the agent starts, and the log says so.

## Checking it

Before it reaches anyone:

```bash
bun run typecheck
bun test
mfw start
mfw logs mercury
```

The typecheck catches a config the new contracts no longer accept, the tests the app's own plugins, the log a
package that no longer loads. With [end-to-end tests](../testing/), `mfw e2e` tells whether the model still uses
the plugins the way it did. Then commit, build the new image, push it and start it on the server, as in
[Running it on a server](../server/#the-image).

## Going back

Going back is starting the previous image: put its tag back in the server's `docker-compose.yml` and run
`docker compose up -d`. That's why each image's tag says which version it is.

One exception: when the new version moved some data at startup (the log said so), the old version may not read it
in its new place. Going back across such a version means going back to the data too, from the backup taken before
the upgrade. So take one before every upgrade ([The data](../server/#the-data)).
