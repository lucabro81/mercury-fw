---
"@mercury-fw/auth-static": minor
---

- for a service in front of the agent calling the HTTP channel with its own token, not only for tests
- a key of `AUTH_STATIC_TOKENS` may be the token's SHA-256, `"sha256:<hex>"`, instead of the token
- `mfw auth-static new-token <id> [--display-name <name>]` prints a new token and its `AUTH_STATIC_TOKENS` line, by digest
- **Breaking:** a token shorter than 32 characters stops the provider, and the HTTP channel doesn't start
- **Migration:** replace short tokens with ones from `mfw auth-static new-token`
