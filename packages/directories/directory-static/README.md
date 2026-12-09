# Static directory

A directory of people for a [Mercury](https://github.com/lucabro81/mercury-fw) agent, kept by hand: who they are, the identities the channels know them by, and their roles. A **directory** is where Mercury learns who someone is beyond what a channel says (Google Chat gives a user id, a login service a subject): which of those identities are the same person, and what they may do. This one is for a small team whose admin keeps the list, and for the test bed.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/directory-static/).

## Contents

- [Adding it](#adding-it)
- [People and identities](#people-and-identities)
- [Roles](#roles)
- [In production](#in-production)

## Adding it

`mfw create --packages directory-static` sets it up. By hand:

```bash
bun add @mercury-fw/directory-static
```

```ts title="mercury.config.ts"
import { staticDirectory } from "@mercury-fw/directory-static";

directory: staticDirectory,
```

Then the list, as JSON, in `DIRECTORY_STATIC_PEOPLE` in `.env`:

```bash title=".env"
DIRECTORY_STATIC_PEOPLE=[{"id": "alice", "displayName": "Alice", "email": "alice@example.com", "roles": ["mercury.act-as-self"], "identities": ["static:alice", "google-chat:users/123"]}]
```

A missing or malformed list stops the directory, and the agent then lets nobody in but the terminal: a broken configuration closes the agent, it never opens it.

## People and identities

Each person has an `id`, a short lowercase name (letters, digits, `.`, `_`, `-`), and optionally a `displayName`, an `email` and `roles`. Mercury knows them as `people:<id>`.

`identities` are the ways the channels know them, written `<provider>:<id>` as the channel or the auth provider vouches for it: `static:<id>` from the [static auth](../../auth/auth-static), `oidc:<sub>` from [OpenID Connect auth](../../auth/auth-oidc), `google-chat:users/<id>` from [Google Chat](../../channels/channel-google-chat). Listing two identities makes them one person: one memory, one private area, the same roles. An identity belongs to one person only.

The directory's name can't be one an auth provider or a channel of the agent gives its people (nor `google-chat`, `oidc`, `oidc-<name>`, `static`, `none`): such a directory doesn't load.

## Roles

Three roles mean something to Mercury itself:

- `mercury.act-as-self` lets a person make Mercury act with its own identity on every plugin, and `mercury.act-as-self.<plugin>` on one plugin only;
- `mercury.context-admin` lets a person change the agent's context while it runs (`/context` on the HTTP channel).

Any other role is the app's own, for its `access.plugins` restrictions ([who may use which plugin](https://lucabro81.github.io/mercury-fw/cookbook/roles/)).

## In production

The list lives in `.env`, so changing it means restarting the agent (`mfw start`). Nothing to keep on a volume. A list that grows past a few people, or that someone else already keeps (a company's login service), is a job for another directory, such as [ZITADEL's](../../tools/plugin-zitadel).
