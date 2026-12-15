---
"@mercury-fw/cli": minor
---

- `mfw create`: a Development group in the list, with `model-bench` and `bench-jira`, written to `devDependencies`
- `mfw create`: `bench/models.yaml` in the new app's `.gitignore`
- **Migration:** to use `mfw bench` in an existing app, `bun add -d @mercury-fw/model-bench` and add `bench/models.yaml` to its `.gitignore`
