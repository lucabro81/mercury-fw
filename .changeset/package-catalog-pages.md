---
"@mercury-fw/channel-google-chat": patch
"@mercury-fw/channel-http": patch
"@mercury-fw/auth-oidc": patch
"@mercury-fw/auth-static": patch
"@mercury-fw/directory-static": patch
"@mercury-fw/plugin-atlassian-admin": patch
"@mercury-fw/plugin-bitbucket": patch
"@mercury-fw/plugin-confluence": patch
"@mercury-fw/plugin-jira": patch
"@mercury-fw/plugin-web-search": patch
"@mercury-fw/plugin-zitadel": patch
"@mercury-fw/web-search-searxng": patch
"@mercury-fw/archive": patch
"@mercury-fw/context-files": patch
"@mercury-fw/conversation-window": patch
"@mercury-fw/corrections": patch
"@mercury-fw/memory": patch
"@mercury-fw/profile": patch
"@mercury-fw/titles": patch
"@mercury-fw/wiki": patch
"@mercury-fw/store-qdrant": patch
"@mercury-fw/trace-jsonl": patch
"@mercury-fw/formatter": patch
"@mercury-fw/cli": patch
"@mercury-fw/kit": patch
---

- README: the package's full documentation (adding it, what it needs in production, its `mfw` commands), also its page on the docs site
- `package.json`: a `description`, and the environment variables the package reads in `mercury.env`
- `mfw create` with the ZITADEL directory: `ZITADEL_AUTH_PROVIDER` in the env example
- `mfw vault`, `mfw qdrant`, `mfw google-chat` and `mfw auth-static` documented in their packages' READMEs instead of the CLI's
