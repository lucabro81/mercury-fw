# create-mercury-agent

## 0.87.0

### Patch Changes

- Updated dependencies [d005d50]
  - @mercury-fw/cli@0.87.0

## 0.86.0

### Patch Changes

- Updated dependencies [c966789]
  - @mercury-fw/cli@0.86.0

## 0.85.0

### Patch Changes

- Updated dependencies [134f2e8]
  - @mercury-fw/cli@0.85.0

## 0.84.0

### Patch Changes

- Updated dependencies [12d87f9]
  - @mercury-fw/cli@0.84.0

## 0.83.0

### Minor Changes

- aa78a98: - **Breaking:** `mfw create` starts from a template, `--template`: `minimal`, `conversational`, `complete`, `knowledge-base`, `jira-assistant`, `web-researcher`; `--starter` is gone: use `--template`
  - **Breaking:** `--channels`, `--plugins`, `--auth` and `--directory` are gone: `--packages` takes catalog packages by name without the scope (`channel-http`, `plugin-jira`, `zitadel-directory`), what they need coming along
  - **Breaking:** a new app is `minimal` (the HTTP channel and `auth-static`) unless a template says otherwise; the memory packages, `store-qdrant` and `trace-jsonl` come with `complete`
  - the wizard asks the template, the names, role and remote only for `minimal`, then "Add packages?": a list of the whole catalog that ticks what a package needs and keeps out what clashes
  - `mfw create` reads what each package declares (`mercury.env`, `mercury.needs`, `mercury.uses`, `mercury.provides`) from the registry; a package it doesn't have yet is left out with a warning, an unreachable registry stops `create`
  - the env example takes each package's variables from its `package.json`, the embedding model only when a package needs one
  - the compose file names the app's image, `image: ${MERCURY_IMAGE:-<app>}` next to `build: .`, and pulls it on a server with `MERCURY_IMAGE` set; `MERCURY_IMAGE` in the env example
  - the compose file, the Dockerfile and the README hold only what the chosen packages need (Qdrant, the wiki's vault and git, the CLI credentials volume)
  - **Migration:** to pull the image on a server with the app's own compose file, add `image: ${MERCURY_IMAGE:-<app>}` under the `mercury` service's `build: .`

### Patch Changes

- Updated dependencies [aa78a98]
  - @mercury-fw/cli@0.83.0

## 0.82.4

### Patch Changes

- @mercury-fw/cli@0.82.4

## 0.82.3

### Patch Changes

- @mercury-fw/cli@0.82.3

## 0.82.2

### Patch Changes

- Updated dependencies [7ed74ff]
  - @mercury-fw/cli@0.82.2

## 0.82.1

### Patch Changes

- Updated dependencies [8a9ab6b]
  - @mercury-fw/cli@0.82.1

## 0.82.0

### Patch Changes

- Updated dependencies [a7b8c0a]
  - @mercury-fw/cli@0.82.0

## 0.81.0

### Patch Changes

- Updated dependencies [7bae05e]
  - @mercury-fw/cli@0.81.0

## 0.80.0

### Patch Changes

- Updated dependencies [4ae08df]
- Updated dependencies [adf660d]
  - @mercury-fw/cli@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/cli@0.79.2

## 0.79.1

### Patch Changes

- @mercury-fw/cli@0.79.1

## 0.79.0

### Patch Changes

- @mercury-fw/cli@0.79.0

## 0.78.0

### Patch Changes

- @mercury-fw/cli@0.78.0

## 0.77.0

### Patch Changes

- Updated dependencies [22bb67b]
- Updated dependencies [63777b4]
  - @mercury-fw/cli@0.77.0

## 0.76.0

### Patch Changes

- Updated dependencies [6534831]
  - @mercury-fw/cli@0.76.0

## 0.75.0

### Patch Changes

- Updated dependencies [21716af]
- Updated dependencies [4d0c1ed]
- Updated dependencies [bcabfa1]
- Updated dependencies [2df58af]
  - @mercury-fw/cli@0.75.0

## 0.74.0

### Patch Changes

- @mercury-fw/cli@0.74.0

## 0.73.0

### Patch Changes

- Updated dependencies [a8e2fe9]
- Updated dependencies [fb1f30a]
- Updated dependencies [4a00b0c]
- Updated dependencies [40fde6b]
- Updated dependencies [b634bd1]
  - @mercury-fw/cli@0.73.0

## 0.72.0

### Patch Changes

- Updated dependencies [468cb12]
  - @mercury-fw/cli@0.72.0

## 0.71.0

### Patch Changes

- @mercury-fw/cli@0.71.0

## 0.70.0

### Patch Changes

- @mercury-fw/cli@0.70.0

## 0.69.0

### Patch Changes

- @mercury-fw/cli@0.69.0

## 0.68.0

### Patch Changes

- @mercury-fw/cli@0.68.0

## 0.67.0

### Patch Changes

- @mercury-fw/cli@0.67.0

## 0.66.0

### Patch Changes

- Updated dependencies [f21aed8]
  - @mercury-fw/cli@0.66.0

## 0.65.1

### Patch Changes

- Updated dependencies [9b2e1bf]
  - @mercury-fw/cli@0.65.1

## 0.65.0

### Patch Changes

- Updated dependencies [7a76257]
  - @mercury-fw/cli@0.65.0

## 0.64.0

### Patch Changes

- @mercury-fw/cli@0.64.0

## 0.63.0

### Patch Changes

- @mercury-fw/cli@0.63.0

## 0.62.0

### Patch Changes

- Updated dependencies [96eb1a8]
  - @mercury-fw/cli@0.62.0

## 0.61.0

### Patch Changes

- @mercury-fw/cli@0.61.0

## 0.60.0

### Patch Changes

- Updated dependencies [4ac0457]
  - @mercury-fw/cli@0.60.0

## 0.59.2

### Patch Changes

- f631dd5: README: a link to the package's page on Mercury's documentation site (https://lucabro81.github.io/mercury-fw/), published from this release on. The HTTP channel's README points to the HTTP API reference there, and the core's memory section to the page that explains it.
- Updated dependencies [f631dd5]
  - @mercury-fw/cli@0.59.2

## 0.59.1

### Patch Changes

- Updated dependencies [44f2540]
  - @mercury-fw/cli@0.59.1

## 0.59.0

### Patch Changes

- @mercury-fw/cli@0.59.0

## 0.58.0

### Patch Changes

- @mercury-fw/cli@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [377ce2a]
  - @mercury-fw/cli@0.57.0

## 0.56.0

### Patch Changes

- Updated dependencies [1126106]
  - @mercury-fw/cli@0.56.0

## 0.55.0

### Patch Changes

- @mercury-fw/cli@0.55.0

## 0.54.0

### Patch Changes

- Updated dependencies [ebde9e2]
- Updated dependencies [5015642]
  - @mercury-fw/cli@0.54.0

## 0.53.2

### Patch Changes

- Updated dependencies [4a9a528]
  - @mercury-fw/cli@0.53.2

## 0.53.1

### Patch Changes

- @mercury-fw/cli@0.53.1

## 0.53.0

### Patch Changes

- Updated dependencies [79a232e]
  - @mercury-fw/cli@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [7939ff2]
  - @mercury-fw/cli@0.52.0

## 0.51.0

### Patch Changes

- @mercury-fw/cli@0.51.0

## 0.50.4

### Patch Changes

- @mercury-fw/cli@0.50.4

## 0.50.3

### Patch Changes

- Updated dependencies [1b786af]
  - @mercury-fw/cli@0.50.3

## 0.50.2

### Patch Changes

- @mercury-fw/cli@0.50.2

## 0.50.1

### Patch Changes

- @mercury-fw/cli@0.50.1

## 0.50.0

### Patch Changes

- @mercury-fw/cli@0.50.0

## 0.49.1

### Patch Changes

- @mercury-fw/cli@0.49.1

## 0.49.0

### Patch Changes

- @mercury-fw/cli@0.49.0

## 0.48.0

### Patch Changes

- Updated dependencies [62bb3a3]
  - @mercury-fw/cli@0.48.0

## 0.47.1

### Patch Changes

- Updated dependencies [e005ca4]
  - @mercury-fw/cli@0.47.1

## 0.47.0

### Patch Changes

- @mercury-fw/cli@0.47.0

## 0.46.1

### Patch Changes

- @mercury-fw/cli@0.46.1

## 0.46.0

### Patch Changes

- @mercury-fw/cli@0.46.0

## 0.45.0

### Patch Changes

- Updated dependencies [812c9c5]
  - @mercury-fw/cli@0.45.0

## 0.44.1

### Patch Changes

- Updated dependencies [c24de78]
  - @mercury-fw/cli@0.44.1

## 0.44.0

### Patch Changes

- Updated dependencies [2c63bbf]
  - @mercury-fw/cli@0.44.0

## 0.43.0

### Patch Changes

- Updated dependencies [07eb858]
  - @mercury-fw/cli@0.43.0

## 0.42.0

### Patch Changes

- @mercury-fw/cli@0.42.0

## 0.41.0

### Patch Changes

- Updated dependencies [2755f61]
  - @mercury-fw/cli@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [0739f77]
  - @mercury-fw/cli@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [881835c]
  - @mercury-fw/cli@0.39.0

## 0.38.1

### Patch Changes

- Updated dependencies [972a17f]
  - @mercury-fw/cli@0.38.1

## 0.38.0

### Patch Changes

- Updated dependencies [de1ee52]
  - @mercury-fw/cli@0.38.0

## 0.37.0

### Patch Changes

- Updated dependencies [fbaa7aa]
  - @mercury-fw/cli@0.37.0

## 0.36.0

### Patch Changes

- @mercury-fw/cli@0.36.0

## 0.35.0

### Patch Changes

- Updated dependencies [8d3e5af]
  - @mercury-fw/cli@0.35.0

## 0.34.0

### Patch Changes

- @mercury-fw/cli@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [a493d9b]
  - @mercury-fw/cli@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [1fa3a97]
  - @mercury-fw/cli@0.32.0

## 0.31.1

### Patch Changes

- @mercury-fw/cli@0.31.1

## 0.31.0

### Patch Changes

- Updated dependencies [6ae8133]
  - @mercury-fw/cli@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [238d4dc]
  - @mercury-fw/cli@0.30.0

## 0.29.4

### Patch Changes

- @mercury-fw/cli@0.29.4

## 0.29.3

### Patch Changes

- Updated dependencies [bd643ab]
  - @mercury-fw/cli@0.29.3

## 0.29.2

### Patch Changes

- Updated dependencies [cc31536]
  - @mercury-fw/cli@0.29.2

## 0.29.1

### Patch Changes

- @mercury-fw/cli@0.29.1

## 0.29.0

### Patch Changes

- Updated dependencies [e498dad]
  - @mercury-fw/cli@0.29.0

## 0.28.4

### Patch Changes

- Updated dependencies [65e78fe]
  - @mercury-fw/cli@0.28.4

## 0.28.3

### Patch Changes

- Updated dependencies [5175e10]
  - @mercury-fw/cli@0.28.3

## 0.28.2

### Patch Changes

- Updated dependencies [0c5bb5b]
  - @mercury-fw/cli@0.28.2

## 0.28.1

### Patch Changes

- Updated dependencies [ab52977]
  - @mercury-fw/cli@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [51bd439]
  - @mercury-fw/cli@0.28.0

## 0.27.1

### Patch Changes

- @mercury-fw/cli@0.27.1

## 0.27.0

### Patch Changes

- Updated dependencies [d2a6be5]
  - @mercury-fw/cli@0.27.0

## 0.26.0

### Patch Changes

- Updated dependencies [8b92abb]
  - @mercury-fw/cli@0.26.0

## 0.25.1

### Patch Changes

- Updated dependencies [5613e5e]
  - @mercury-fw/cli@0.25.1

## 0.25.0

### Patch Changes

- @mercury-fw/cli@0.25.0
