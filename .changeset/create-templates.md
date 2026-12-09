---
"@mercury-fw/cli": minor
"create-mercury-agent": minor
---

- **Breaking:** `mfw create` starts from a template, `--template`: `minimal`, `conversational`, `complete`, `knowledge-base`, `jira-assistant`, `web-researcher`; `--starter` is gone: use `--template`
- **Breaking:** `--channels`, `--plugins`, `--auth` and `--directory` are gone: `--packages` takes catalog packages by name without the scope (`channel-http`, `plugin-jira`, `zitadel-directory`), what they need coming along
- **Breaking:** a new app is `minimal` (the HTTP channel and `auth-static`) unless a template says otherwise; the memory packages, `store-qdrant` and `trace-jsonl` come with `complete`
- the wizard asks the template, the names, role and remote only for `minimal`, then "Add packages?": a list of the whole catalog that ticks what a package needs and keeps out what clashes
- `mfw create` reads what each package declares (`mercury.env`, `mercury.needs`, `mercury.uses`, `mercury.provides`) from the registry; a package it doesn't have yet is left out with a warning, an unreachable registry stops `create`
- the env example takes each package's variables from its `package.json`, the embedding model only when a package needs one
- the compose file names the app's image, `image: ${MERCURY_IMAGE:-<app>}` next to `build: .`, and pulls it on a server with `MERCURY_IMAGE` set; `MERCURY_IMAGE` in the env example
- the compose file, the Dockerfile and the README hold only what the chosen packages need (Qdrant, the wiki's vault and git, the CLI credentials volume)
- **Migration:** to pull the image on a server with the app's own compose file, add `image: ${MERCURY_IMAGE:-<app>}` under the `mercury` service's `build: .`
