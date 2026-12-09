# SearXNG search

[SearXNG](https://docs.searxng.org) as the search engine of a [Mercury](https://github.com/lucabro81/mercury-fw) agent's [web search](../plugin-web-search). SearXNG is a search engine you run yourself, next to the app: it asks the search engines it's set up for and merges what they answer, so queries need no API key and go nowhere else. This package calls its `/search` with `format=json` and hands the web search plugin the title, address and excerpt of each result.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/web-search-searxng/).

## Contents

- [Adding it](#adding-it)
- [The instance](#the-instance)
- [In production](#in-production)

## Adding it

`mfw create --packages plugin-web-search` sets it up with the web search plugin, which needs it. By hand, `bun add @mercury-fw/web-search-searxng` and give it to the plugin:

```ts title="mercury.config.ts"
import { webSearchPlugin } from "@mercury-fw/plugin-web-search";
import { searxngBackend } from "@mercury-fw/web-search-searxng";

plugins: [webSearchPlugin({ backend: searxngBackend({ url: process.env.SEARXNG_URL || "http://searxng:8080" }) })],
```

`SEARXNG_URL` is where the instance answers (`http://searxng:8080`, the compose service below), and `SEARXNG_SECRET` the key SearXNG itself needs, any long random string:

```bash
openssl rand -hex 32
```

## The instance

`mfw create` writes, with it, a `searxng` service in `docker-compose.yml`, reachable only on the compose network, its settings in `searxng/settings.yml`, and the two variables in the env example. An app that didn't get it from `mfw create` adds it by hand. The service goes under `services:` in `docker-compose.yml`, with `searxng` in the `mercury` service's `depends_on`:

```yaml
  searxng:
    # SearXNG publishes no major version tags, only latest and dated ones.
    image: searxng/searxng:latest
    restart: unless-stopped
    environment:
      # SearXNG exits on its default key: without one, compose says so instead.
      SEARXNG_SECRET: ${SEARXNG_SECRET:?set SEARXNG_SECRET in .env (see .env.example)}
    volumes:
      - ./searxng/settings.yml:/etc/searxng/settings.yml:ro
```

and `searxng/settings.yml` turns the JSON format on (it's off by default, and the backend gets HTTP 403 without it):

```yaml
use_default_settings: true
server:
  limiter: false
  image_proxy: false
search:
  formats:
    - html
    - json
```

The limiter is off because only the app asks, on the compose network. An instance of your own somewhere else works the same way, as long as its settings list `json` among the formats: point `SEARXNG_URL` at it.

## In production

- **Don't publish the service's port** on the host with these settings: with the limiter off, anyone reaching it could use it without limits.
- **`SEARXNG_SECRET`** lives in the env file, never in the compose file or the image.
- **Nothing to back up**: SearXNG keeps no state of its own here.
- **Outgoing traffic**: the `searxng` container reaches the search engines it asks, over HTTPS.
