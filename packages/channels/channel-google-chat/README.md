# Google Chat

Puts a [Mercury](https://github.com/lucabro81/mercury-fw) agent on Google Chat as a **Chat app** in your Google Workspace: people find it in Google Chat, message it directly or add it to a space, and it answers there. While it works it shows a card with what it's doing, and an action that needs [confirmation](https://lucabro81.github.io/mercury-fw/concepts/confirmations/) comes with a button.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/channel-google-chat/).

## Contents

- [How it connects](#how-it-connects)
- [Adding it](#adding-it)
- [Setting up the Chat app](#setting-up-the-chat-app)
- [Commands](#commands)
- [What people see](#what-people-see)
- [Connecting an app to an existing Chat app](#connecting-an-app-to-an-existing-chat-app)
- [When the subscription disappears](#when-the-subscription-disappears)
- [In production](#in-production)

## How it connects

Google Chat doesn't call your server directly. It publishes each event (a message, a button click) on a **Pub/Sub topic**, Google Cloud's message queue, and the agent reads them from a **subscription** to that topic. It answers through the Chat API, as a **service account** (an account for programs, with a key instead of a password). So the agent needs no public address, only three settings: the subscription (`GOOGLE_CHAT_PUBSUB_SUBSCRIPTION`), and the service account's email and key (`GOOGLE_CHAT_APP_CLIENT_EMAIL`, `GOOGLE_CHAT_APP_PRIVATE_KEY`). With the subscription empty the channel stays off.

Each message reaches the agent as `google-chat:users/<id>`, the sender's Chat account, with their email when Google vouches for it (a person's, never a bot's), which a [directory](https://lucabro81.github.io/mercury-fw/concepts/people/) can use to recognize them: the [ZITADEL directory](../../tools/plugin-zitadel) does.

## Adding it

`mfw create --packages channel-google-chat` sets it up. By hand:

```bash
bun add @mercury-fw/channel-google-chat
```

The channel brings in `protobufjs` (through Google's Pub/Sub client), whose install script Bun blocks unless the app trusts it, so add it to `trustedDependencies` in the app's `package.json`:

```json
"trustedDependencies": ["protobufjs"]
```

```ts title="mercury.config.ts"
import { googleChatChannel } from "@mercury-fw/channel-google-chat";

channels: [googleChatChannel],
```

Then the Chat app itself, below.

This version is written for version 7 of the channel contract, and needs the framework at 0.73 or later: a core with an older contract skips it, and the log says why.

## Setting up the Chat app

Each Mercury instance needs a Chat app of its own: its own Google Cloud project, Pub/Sub topic, subscription and service account. Two instances on one subscription either both answer or split a conversation between them, each with no memory of the other's half.

Everything goes through `gcloud` except two pages of Cloud Console (steps 6 and 7), which have no command or API. You need:

- a Google Workspace Business or Enterprise account: Chat apps don't exist for personal Gmail accounts;
- `gcloud` logged in with that account (`gcloud auth login <you@company.com>`), allowed to create projects and link a billing account;
- the app with its dependencies installed (`bun install`), for `mfw` in step 5.

### 1. Name things

Every command below reads these variables, so set them once in the shell you'll run the steps from:

```bash
PROJECT_ID=<a new project id, globally unique>
BILLING_ACCOUNT_ID=<from: gcloud billing accounts list>
TOPIC=mercury-chat-events
SUBSCRIPTION=mercury-chat-sub
SA_NAME=mercury-bot
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
```

### 2. Create the project

Pub/Sub needs billing on the project even when its usage stays inside the free tier.

```bash
gcloud projects create "$PROJECT_ID" --name="Mercury"
gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT_ID"
gcloud services enable chat.googleapis.com pubsub.googleapis.com iam.googleapis.com --project="$PROJECT_ID"
```

### 3. Create the topic, and let Google Chat publish on it

Google Chat delivers the app's events by publishing them on this topic as its own service account, `chat-api-push@system.gserviceaccount.com`, which needs the publisher role there.

```bash
gcloud pubsub topics create "$TOPIC" --project="$PROJECT_ID"
gcloud pubsub topics add-iam-policy-binding "$TOPIC" \
  --project="$PROJECT_ID" \
  --member="serviceAccount:chat-api-push@system.gserviceaccount.com" \
  --role="roles/pubsub.publisher"
```

### 4. Create the subscription

`--expiration-period=never` matters: by default Pub/Sub deletes a subscription nobody has pulled from in 31 days, so an instance that stays off for a month would come back to a `NOT_FOUND` (see [When the subscription disappears](#when-the-subscription-disappears)).

```bash
gcloud pubsub subscriptions create "$SUBSCRIPTION" --topic="$TOPIC" --expiration-period=never --project="$PROJECT_ID"
```

### 5. Create the service account and its key

The service account is who Mercury runs as: it reads the subscription and posts to Chat. It needs the subscriber role on the subscription and nothing on the project.

```bash
gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT_ID" --display-name="Mercury bot"
gcloud pubsub subscriptions add-iam-policy-binding "$SUBSCRIPTION" \
  --project="$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/pubsub.subscriber"
gcloud iam service-accounts keys create key.json --iam-account="$SA_EMAIL" --project="$PROJECT_ID"
```

A service account takes a few seconds to become visible to the rest of Google Cloud: if the binding fails saying the account doesn't exist, wait a moment and run it again.

Then, from the app's folder, write the key and the subscription into its `.env` with `mfw google-chat set-key` (see [Commands](#commands)), and delete the key file:

```bash
mfw google-chat set-key key.json --subscription "projects/${PROJECT_ID}/subscriptions/${SUBSCRIPTION}"
rm key.json
```

### 6. Configure the consent screen (Cloud Console)

Open [Google Auth Platform → Branding](https://console.cloud.google.com/auth/branding) with the project selected (the project picker is at the top of the page), click **Get Started**, then:

1. **App name**: what users see, e.g. `Mercury`. **User support email**: your address. Click **Next**.
2. **Audience**: pick **Internal**. Click **Next**.
3. **Contact Information**: your address. Click **Next**.
4. Check **I agree to the Google API Services: User Data Policy**, click **Continue**, then **Create**.

No scopes to add: an internal app doesn't list them. Google's own guide to this screen is [Configure the OAuth consent screen](https://developers.google.com/workspace/guides/configure-oauth-consent).

### 7. Configure the Chat app (Cloud Console)

Open the Chat API's configuration page for the project, `https://console.developers.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=<PROJECT_ID>` (or **APIs & Services → Enabled APIs & Services → Google Chat API → Configuration**), and set:

1. **Build this Chat app as a Google Workspace add-on**: unchecked (confirm in the dialog if it asks).
2. **App name**: the name users search for in Chat (up to 25 characters). **Avatar URL**: an HTTPS link to a square image. **Description**: one line (up to 40 characters).
3. **Interactive features**: turn on **Enable interactive features**. Without them nobody can write to the app or click its confirmation buttons.
4. **Functionality**: check **Join spaces and group conversations**.
5. **Connection settings**: pick **Cloud Pub/Sub** and paste the topic's full name, `projects/<PROJECT_ID>/topics/<TOPIC>`.
6. **Visibility**: check **Make this Google Chat app available to specific people and groups in <your domain>** and enter who can use it: up to five people or Google Groups (a group covers everyone in it).
7. **Logs**: check **Log errors to Logging**, so a delivery error from Chat shows up in the project's logs.
8. **Commands**: click **Add a command**, pick **Slash command** as **Command type**, enter `/stop` as **Slash command name**, any free **Command ID** from 1 to 1000 (`1` on a new app) and a **Description** of up to 50 characters, such as "Stop the answer in progress". Leave **Open a dialog** unchecked, and click **Save** in the form. The channel recognises the command by its name, so the id is up to you.

Click **Save**. These labels follow Google's own guides, which say more about each field: [Build a Google Chat app behind a firewall with Pub/Sub](https://developers.google.com/workspace/chat/quickstart/pub-sub), [Configure the Google Chat API](https://developers.google.com/workspace/chat/configure-chat-api) and [Respond to Google Chat app commands](https://developers.google.com/workspace/chat/commands). Console moves things around now and then, so trust the meaning over the exact position.

### 8. Start and try it

Start the app (`mfw start`) and check that the channel came up without errors:

```bash
mfw logs mercury
```

`[channel] google-chat started` with no `pubsub stream error` after it means Mercury is pulling from the subscription. Then, in Google Chat, start a new chat and search the app's name (it shows up only for the people and groups in **Visibility**), or add it to a space; write to it and it answers.

## Commands

`mfw google-chat set-key <key-file> [--subscription <name>]` writes the channel's credentials into the app's env file, from the service account's JSON key (the file `gcloud iam service-accounts keys create` writes): `GOOGLE_CHAT_APP_CLIENT_EMAIL`, and `GOOGLE_CHAT_APP_PRIVATE_KEY` on one line with literal `\n`, the way the channel reads it. With `--subscription` (`projects/<project>/subscriptions/<name>`) it sets `GOOGLE_CHAT_PUBSUB_SUBSCRIPTION` too; without it, that line stays as it is, which is what you want when only the key changes.

```bash
mfw google-chat set-key key.json --subscription projects/my-project/subscriptions/mercury-chat-sub
mfw google-chat set-key new-key.json
```

Older values and the empty lines `mfw create` leaves are replaced, the other lines stay alone, and the key is never printed. It checks everything before writing: the file has to be a service account key and the subscription has to have that shape, otherwise it exits 1 saying why and the env file stays as it was. It runs on your machine, and a relative `<key-file>` is read from the folder you run it in. Delete the key file afterwards; `mfw start` applies the change to a running app.

It's the channel's own command, from 0.14.0 on, so an app has it exactly when it has the channel.

## What people see

Every text the channel shows a person (the cards' titles and status lines, the confirm button, the replies to a confirmation) is in their language: the one they asked the assistant for, else the language of their Chat client when the event carries it, else the app's default. The cards' own texts are `google-chat.` keys an app translates in its language files. The time zone of their Chat client, when the event carries it (`common.timeZone`), goes to the core the same way: the model reads each message with the time there, unless the person saved a zone of their own.

When a tool stages an action that needs confirming, the channel sends a card with the action and a button per choice the tool offers: one "Confirm" for a plain staging (deleting a Jira issue, say), more when there's a choice to make (the web search plugin offers "Only this time" and "Always for \<host\>", in the person's language, before reading a page on a host nobody allowed). Clicking a button confirms that choice and the others die with it, and the card shows the choice taken instead of the buttons; typing the token in the conversation does the same, leaving the card as it is. A click that confirms nothing (the request expired, or in a shared space it's someone else's) leaves the card for whoever has to choose. When the confirmed action's result goes back to the model (a page read after the person allowed it), the channel runs the conversation's turn again instead of sending the raw result, so the answer comes from the model, built on what came back.

### Stopping an answer

Google Chat has no Esc key, so the channel gives two ways to stop an answer that's taking too long or going the wrong way: the **Stop** button on every card still in progress, or a message saying `/stop`. Either one ends the answer and throws away the messages the person had sent behind it, still waiting their turn. Nothing of the half answer is sent, and the card in progress says it stopped (or a short message does, when no card was in progress). The agent remembers the question with a note that the answer was stopped, so "never mind, do this instead" makes sense to it. A command a tool already ran stays done, though: the stop cuts the model, not the command.

Only the person who asked can stop their answer: in a shared space, someone else's Stop or `/stop` finds nothing of theirs running, and `/stop` with nothing running says so.

`/stop` works as a plain message already. Registering it as a slash command in the Chat app's configuration (step 7, item 8) puts it among the commands Chat suggests, and in a space it then reaches the agent without mentioning it.

### Logins

When a plugin that acts as the person (Jira, Bitbucket) needs them to log in, the channel sends a card with a button that opens the service's login, one card for each service, and the answer stops there until they've logged in and written again. The card is visible only to that person: in a direct message the space is already theirs, in a shared space the card is a private message to whoever asked, since anyone else opening it would log their own account in as them. The service sends the browser back to the HTTP channel's `/login/callback`, so the app needs [`@mercury-fw/channel-http`](https://www.npmjs.com/package/@mercury-fw/channel-http) with `HTTP_SURFACE_PUBLIC_URL` too; without it Mercury answers that nobody can log in on this instance.

## Connecting an app to an existing Chat app

When the Chat app is already set up and the Mercury instance behind it changes (the app scaffolded again, or moved to another machine), the new app only needs a key of the service account and the subscription's name in its `.env`. It replaces the old instance, it doesn't run next to it: stop the old one first, two instances on one subscription split the conversations between them.

If you don't have the project's id at hand, `gcloud projects list` shows it; then the service account and the subscription:

```bash
PROJECT_ID=<the project's id>
gcloud iam service-accounts list --project="$PROJECT_ID"
gcloud pubsub subscriptions list --project="$PROJECT_ID" --format="value(name)"
```

```bash
SA_EMAIL=<the EMAIL column of the service account Mercury runs as>
SUBSCRIPTION=<the part after subscriptions/>
```

Then, from the new app's folder, create a key, write it into the `.env` with the subscription, and delete the key file:

```bash
gcloud iam service-accounts keys create key.json --iam-account="$SA_EMAIL" --project="$PROJECT_ID"
mfw google-chat set-key key.json --subscription "projects/${PROJECT_ID}/subscriptions/${SUBSCRIPTION}"
rm key.json
```

The old instance's key stays valid until you delete it, and a service account holds at most 10 keys, after which `keys create` fails. List them and delete the ones no instance uses anymore:

```bash
gcloud iam service-accounts keys list --iam-account="$SA_EMAIL" --project="$PROJECT_ID" --managed-by=user
gcloud iam service-accounts keys delete <KEY_ID> --iam-account="$SA_EMAIL" --project="$PROJECT_ID"
```

The key the new app uses is the one with the latest `CREATED_AT`.

Start it and check it as in [step 8](#8-start-and-try-it).

## When the subscription disappears

A subscription created before `--expiration-period=never` was in step 4 still has the default policy, and Pub/Sub deletes it after 31 days without a pull. The channel then logs `NOT_FOUND` on the subscription, while the topic, the service account and the Chat app's configuration are all still there.

Set the variables again first, taking them from the app's `.env`: `GOOGLE_CHAT_PUBSUB_SUBSCRIPTION` is `projects/<PROJECT_ID>/subscriptions/<SUBSCRIPTION>`, and `SA_EMAIL` is `GOOGLE_CHAT_APP_CLIENT_EMAIL`. The topic isn't written anywhere in the app: `gcloud pubsub topics list --project="$PROJECT_ID"` shows it (a project made with these steps has only that one).

```bash
PROJECT_ID=<the part after projects/>
SUBSCRIPTION=<the part after subscriptions/>
SA_EMAIL=<GOOGLE_CHAT_APP_CLIENT_EMAIL>
TOPIC=<the last part of the name the topics list prints>
```

To tell which piece is missing:

```bash
gcloud pubsub topics list --project="$PROJECT_ID"
gcloud pubsub subscriptions list --project="$PROJECT_ID"
```

If only the subscription is gone, recreate it on the same topic and with the same name, so `GOOGLE_CHAT_PUBSUB_SUBSCRIPTION` doesn't change, then give the service account its subscriber role back (it went away with the subscription):

```bash
gcloud pubsub subscriptions create "$SUBSCRIPTION" --topic="$TOPIC" --expiration-period=never --project="$PROJECT_ID"
gcloud pubsub subscriptions add-iam-policy-binding "$SUBSCRIPTION" \
  --project="$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/pubsub.subscriber"
```

Then restart the app (`mfw restart`). The messages sent while the subscription was missing are lost, though: Pub/Sub keeps messages only for a subscription that exists.

If the topic is gone too, redo steps 3 to 5 and, in step 7, paste the new topic in **Connection settings**.

To keep a subscription that's still there from expiring:

```bash
gcloud pubsub subscriptions update "$SUBSCRIPTION" --expiration-period=never --project="$PROJECT_ID"
```

## In production

- **No public address.** The agent pulls its events from Pub/Sub, so nothing reaches it from outside; it only has to reach Google's APIs over HTTPS.
- **One running agent per Chat app.** Two instances on one subscription split the conversations between them: stop the old one before starting a new one on the same subscription.
- **The key** lives in the env file, never in the image. Delete the key files `gcloud` writes once `mfw google-chat set-key` has read them, and the keys no instance uses anymore (a service account holds at most 10).
- **The subscription** must not expire: create it with `--expiration-period=never` (step 4).
- **Logins** to the services plugins act on as the person need the [HTTP channel](../channel-http) too, reachable at `HTTP_SURFACE_PUBLIC_URL`.
