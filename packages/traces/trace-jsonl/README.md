# Traces in JSON lines

Writes the [traces](https://lucabro81.github.io/mercury-fw/concepts/traces/) of a [Mercury](https://github.com/lucabro81/mercury-fw) agent, the record of what it did event by event, to files: one JSON line per event, one file per day. It's the simplest place to keep them and to read them: `grep`, `jq` and `tail -f` are enough. It moves with the framework, at the same version as `@mercury-fw/core`.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/trace-jsonl/).

## Contents

- [Adding it](#adding-it)
- [Reading them](#reading-them)
- [In production](#in-production)

## Adding it

The `complete` template has it, and so do the templates built on it. By hand, `bun add @mercury-fw/trace-jsonl` and give it to `traces`:

```ts title="mercury.config.ts"
import { jsonlTraces } from "@mercury-fw/trace-jsonl";

traces: { sink: jsonlTraces() },                 // level "meta"
traces: { sink: jsonlTraces({ keepDays: 14 }), level: "args" },
```

| Option | |
|---|---|
| `keepDays` | How many days with activity to keep, 7 when left out. A whole number from 1 up; anything else stops the app at startup. |

Without `traces` the agent records nothing.

The files go in the folder the core gives the sink, `traces/` in Mercury's data folder (`MERCURY_DATA_PATH`), named after the UTC day of their events (`2026-11-11.jsonl`). The core has already cut each event to the agent's level and replaced who someone is with a pseudonym, so what's in a file is what the level allows, nothing more.

## Reading them

From the app's folder (the agent's container has no `jq`, so copy them out to use it):

```bash
docker compose exec -T mercury sh -c 'cat "$MERCURY_DATA_PATH"/traces/*.jsonl' > traces.jsonl
```

`keepDays` counts days with activity, not calendar days: an agent that works two days and then sits idle for a month still has those two days. Older day files go when the agent starts and when a new day's first event arrives; any other file in the folder is left alone.

## In production

- **The files** live on the app's data volume, under `MERCURY_DATA_PATH`; `keepDays` decides how much of it they take.
- **A write that fails** (a full or read-only volume) never reaches the turn that caused it: it's logged once, and events are lost until writing works again. Keep an eye on the volume's free space.
- **The level** decides what the files hold: `meta` (the default) keeps no arguments of the tools, `args` keeps them, which may be personal data.
