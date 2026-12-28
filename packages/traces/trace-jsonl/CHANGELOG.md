# @mercury-fw/trace-jsonl

## 0.87.0

### Patch Changes

- @mercury-fw/channel-types@0.87.0

## 0.86.0

### Patch Changes

- @mercury-fw/channel-types@0.86.0

## 0.85.0

### Patch Changes

- @mercury-fw/channel-types@0.85.0

## 0.84.0

### Patch Changes

- @mercury-fw/channel-types@0.84.0

## 0.83.0

### Patch Changes

- aa78a98: - README: which `mfw create` templates have it
  - @mercury-fw/channel-types@0.83.0

## 0.82.4

### Patch Changes

- a6fac88: - `package.json` declares the capabilities it needs, uses or provides (`mercury.needs`, `mercury.uses`, `mercury.provides`), which its page on the documentation site shows with the packages on the other side
  - @mercury-fw/channel-types@0.82.4

## 0.82.3

### Patch Changes

- @mercury-fw/channel-types@0.82.3

## 0.82.2

### Patch Changes

- 7ed74ff: - README: the package's full documentation (adding it, what it needs in production), also its page on the docs site
  - `package.json`: a `description`
  - @mercury-fw/channel-types@0.82.2

## 0.82.1

### Patch Changes

- @mercury-fw/channel-types@0.82.1

## 0.82.0

### Patch Changes

- @mercury-fw/channel-types@0.82.0

## 0.81.0

### Patch Changes

- @mercury-fw/channel-types@0.81.0

## 0.80.0

### Patch Changes

- Updated dependencies [adf660d]
  - @mercury-fw/channel-types@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/channel-types@0.79.2

## 0.79.1

### Patch Changes

- @mercury-fw/channel-types@0.79.1

## 0.79.0

### Patch Changes

- @mercury-fw/channel-types@0.79.0

## 0.78.0

### Patch Changes

- @mercury-fw/channel-types@0.78.0

## 0.77.0

### Patch Changes

- @mercury-fw/channel-types@0.77.0

## 0.76.0

### Patch Changes

- Updated dependencies [6534831]
  - @mercury-fw/channel-types@0.76.0

## 0.75.0

### Patch Changes

- Updated dependencies [bf7b7f3]
- Updated dependencies [2df58af]
  - @mercury-fw/channel-types@0.75.0

## 0.74.0

### Patch Changes

- Updated dependencies [9c78729]
  - @mercury-fw/channel-types@0.74.0

## 0.73.0

### Patch Changes

- 4a00b0c: - **Breaking:** new required `MERCURY_DATA_PATH`, the folder for Mercury's own state (account links, profiles, plugins' `dataDir`, traces, `trace-secret`), no longer in the vault's `.mercury/`; the start stops without it
  - first start with an empty data folder copies the vault's `.mercury/` into it, leaving the original in place; a failed copy is undone and stops the start
  - `system.migrated` trace event when that copy happens
  - `mfw identity` reads the links from `MERCURY_DATA_PATH`
  - `mfw reset wiki` no longer deletes links, profiles and traces
  - `mfw reset data` deletes the `mercury-data` volume
  - `mfw create`: new apps get a `mercury-data` volume mounted at `/app/data` and `MERCURY_DATA_PATH=/app/data`
  - **Migration:** in `Dockerfile`, add `/app/data` to the `mkdir -p` and the `chown mercury:mercury` of the volumes' mount points; in `docker-compose.yml`, add `- mercury-data:/app/data` to the `mercury` service's `volumes` and `mercury-data:` with `name: <app>_mercury-data` under the top-level `volumes`; in `.env`, add `MERCURY_DATA_PATH=/app/data`; then `mfw start`
- Updated dependencies [fb1f30a]
- Updated dependencies [b634bd1]
  - @mercury-fw/channel-types@0.73.0

## 0.72.0

### Minor Changes

- 468cb12: - new package: `jsonlTraces({ keepDays? })`, a trace sink writing a JSONL file per day in `.mercury/traces/`, keeping the last `keepDays` days with activity (7 by default)

### Patch Changes

- Updated dependencies [468cb12]
  - @mercury-fw/channel-types@0.72.0
