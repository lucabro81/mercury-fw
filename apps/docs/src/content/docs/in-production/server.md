---
title: Running it on a server
description: What every Mercury app needs to run somewhere other than your machine, whatever its packages, from the host to the backups.
sidebar:
  order: 1
---

On your machine an app runs with `mfw start`, which builds its image and starts it with Docker Compose next to
its services. On a server it's the same app in the same container, with three differences: the image is built once,
somewhere else, and the server only runs it; the settings and the data live on the server, never in the image; and
someone has to keep a copy of that data. This page is the part every app has in common. Each package adds what it
needs on its own page, in its **In production** section ([the packages](../../plugins/)).

## The host

- **Docker with Compose**: the app is a container, and its services (Qdrant, SearXNG, what its packages bring) run
  next to it, as on your machine.
- **Linux on x86_64 or arm64.** The command-line tools plugins download are built for those two (and for Apple
  Silicon Macs, for development): any other machine can't run them.
- **Disk for the volumes**, which grow with the conversations, the memory and the traces (see
  [The data](#the-data)).
- **The model.** The agent calls a model through `OLLAMA_HOST`, which must be reachable from inside the container. On
  your machine it's usually `http://host.docker.internal:11434`, Ollama running on the same computer; on a server
  it's the address of the machine serving the model. The models named in `OLLAMA_MODEL` and `OLLAMA_EMBEDDING_MODEL`
  must be pulled there already. With the models on a vLLM server the address is `VLLM_HOST`: see
  [its page](../../plugins/provider-vllm/#in-production).

## The image

The image is the app with everything it needs to run: Bun, the app's code, its dependencies, the binaries its
plugins download when they install. It holds no setting and no data. Build it where you develop, or in a pipeline,
and push it to a **registry** (Docker Hub, GitHub's, GitLab's, your company's) the server pulls from.

Build it for the server's platform. The plugins download their tools while the image builds, for the platform the
build runs on, so an image built on an Apple Silicon Mac for an x86 server carries tools that can't run there:

```bash
docker buildx build --platform linux/amd64 \
  -t registry.example.com/team/my-agent:0.3.0-a1b2c3d \
  --push .
```

Tag each image with something that says what's in it, the app's version and the commit for example, never only
`latest`: going back to the previous version means starting the previous tag, and that tag must still say
which one it is.

## Compose on the server

The `docker-compose.yml` `mfw create` writes serves both places. Its app service has `build: .`, which builds the
image on your machine, and `image: ${MERCURY_IMAGE:-my-agent}`, which names it:

```yaml title="docker-compose.yml"
services:
  mercury:
    build: .
    image: ${MERCURY_IMAGE:-my-agent}
    restart: unless-stopped
    # …the volumes, the ports, the services the packages need
```

On the server the same file takes the image from the registry: set `MERCURY_IMAGE` in the server's `.env` to the tag
you pushed (`MERCURY_IMAGE=registry.example.com/team/my-agent:0.3.0-a1b2c3d`). Nothing else changes: the services,
the volumes, the restart policy are the ones you run at home, and a package that brings a service brings it to both.

The server's folder holds this file, the app's `.env`, and any file its services mount (SearXNG's
`searxng/settings.yml`). Log in to the registry once (`docker login registry.example.com`), then:

```bash
docker compose pull
docker compose up -d --no-build
```

`--no-build` keeps compose from building what it should pull: the server has no sources to build from.

`mfw` works only inside an app's own folder (it looks for `mercury.config.ts`), so on a server holding just these
files the commands are Docker's own; `docker compose logs -f mercury` is `mfw logs`.

## Settings and secrets

Everything the app reads from the environment lives in the server's `.env`: the model, the channels' keys, the
auth providers' settings, every package's variables (each package's page lists them). Never in the image: the
`.dockerignore` `mfw create` writes leaves every `.env` out of the build. Keep the file readable only by whoever runs
the app (`chmod 600 .env`), and change a setting by editing it and starting the app again (`docker compose up -d`).

The command-line tools' logins (Jira's, Bitbucket's, ZITADEL's) aren't in `.env` either: they're made once, in the
container, and kept on the `cli-credentials` volume (each plugin's page says how). Nothing is carried between
machines: the server sets up its own. `mfw credentials setup` does it from the app's folder with its dependencies
installed, since it reads what each plugin declares from them; on a server holding only the files above, run the
setup command the plugin declares in a one-off container instead, which writes the login onto the same volume:

```bash
docker compose run --rm --no-deps mercury jira init
```

## The data

The container keeps nothing: what has to survive a restart or a new image lives on Docker volumes, named after the
app (`my-agent_mercury-data`).

| Volume | What's on it | There when |
|---|---|---|
| `mercury-data` | Mercury's own state, in `MERCURY_DATA_PATH`: the linked accounts, how each person wants to be called, the actions waiting for confirmation, the plugins' data, the traces, the context's settings and change log | always |
| `cli-credentials` | the command-line tools' logins | the app has a plugin with one |
| `wiki-vault` | the wiki, a git repository | the app has the [wiki](../../plugins/wiki/) |
| `qdrant-data` | the memory and every conversation word for word | the app has [Qdrant's store](../../plugins/store-qdrant/) |

Back them up. The simplest copy is a tarball of each volume, with the app stopped so nothing writes halfway through:

```bash
docker compose stop
docker run --rm -v my-agent_mercury-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/mercury-data-$(date +%F).tgz -C /data .
docker compose start
```

Restoring is the same the other way round, into an empty volume. What's on `qdrant-data` and `wiki-vault` is what
people said and wrote: treat the copies like the rest of your personal data.

## The first start

Read the log as the app starts:

```bash
docker compose logs -f mercury
```

```text
mercury-1  | [channel] http started
mercury-1  | [service] up — channels and crons started; waiting for SIGINT/SIGTERM
```

A package that can't start doesn't stop the app: it's left out, and the log says which one and why (`plugin "jira"
failed to load, skipped: …`, a channel the same way). That's why the log is the first thing to read on a new server:
an app that answers isn't necessarily an app with all its packages. A missing variable, a tool not logged in, a
service not reachable all show up there.

## What each package adds

The rest depends on what the app is made of, and each package says it in its **In production** section: HTTPS in
front of the [HTTP channel](../../plugins/channel-http/#in-production), Qdrant's port never published, the logins of
the command-line tools, SearXNG's secret. Go through the packages in the app's `package.json` once, before the
first deploy.

Then [Upgrading](../upgrading/) says how a new version reaches the server, and how to go back.
