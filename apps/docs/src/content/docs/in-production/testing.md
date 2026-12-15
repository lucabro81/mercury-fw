---
title: Testing an agent
description: End-to-end tests with mfw e2e, which send messages to the app's real model and check what it did, before an upgrade or a new plugin reaches anyone.
sidebar:
  order: 3
---

A plugin's own tests check its code. What they can't check is the model: whether it picks the right tool, writes the
command its skill describes, gets there at the first try, and says the right thing in the end. That depends on the
model the app runs on, its configuration, what's in its wiki and memory, and the logins of its tools, so it's
checked on the app itself: `mfw e2e` sends messages to it and looks at what each turn did.

Run them when something changes what the model sees: a new plugin or skill, a new model, an
[upgrade](../upgrading/). They don't belong in CI: the results depend on the model and on the app's data and accounts,
which a CI runner shouldn't have.

```bash
mfw e2e
mfw e2e e2e/jira.e2e.ts --repeat 3
```

Without arguments it runs every `e2e/*.e2e.ts` in the app; with files, those (they can live anywhere). It prints
every check of every run, keeps everything (each turn's calls and answer, each check) in `e2e/results/<time>/`, which
`.gitignore` leaves out, and exits 1 when a case didn't pass. The app must be built and its `.env` filled in, as for
`mfw repl`. `--repeat N` runs each case N times, overriding its own `repeat`. An app made from a
[template](../../getting-started/templates/) set up for a task comes with a test to start from.

## Writing a test

A test is a TypeScript file whose default export is `e2e({ … })`, from `@mercury-fw/cli/e2e` (every app has the CLI among its devDependencies, so the types are there):

```ts
import { e2e } from "@mercury-fw/cli/e2e";

export default e2e({
  // What the app must have, by catalog id: checked before anything runs.
  plugins: ["jira"],
  channels: [],
  cases: [
    {
      name: "project key, at the first try",
      turns: ["On Jira, what is the project key of Customer Support?"],
      repeat: 3, // the model isn't deterministic
      minPasses: 3, // how many runs must pass; default every one
      check: (run, expect) => {
        expect.everyCall("jiraCommand", (c) => String((c.input as { command: string }).command).includes("--select "));
        expect.noFailedCalls();
        expect.callCount({ max: 3 });
        expect.answer(/\bCS\b/);
      },
    },
  ],
});
```

Each run of a case gets a fresh REPL session. `check` receives the run, `run.turns` in order and `run.last`, each turn with:

- `calls`: the tool calls, each with `tool`, `input`, `output`, `ok` (false for a failed call, or one that never got a result) and `pending` (an irreversible command staged for confirmation: it worked, and its output holds the token);
- `answer`: the turn's final text (what the model wrote; a list `present` adds afterwards isn't part of it);
- `seconds`: how long it took, for the report.

The `expect` helpers record a named check each and never stop the others, so a failed run shows every check that failed:

| Helper | Passes when |
|---|---|
| `call(tool, match?)` | at least one call to `tool` (matching `match`, when given) |
| `everyCall(tool, match)` | there are calls to `tool`, and every one matches |
| `noFailedCalls()` | no call failed |
| `callCount({ min?, max? }, tool?)` | the number of calls, to any tool or to `tool`, is within the bounds |
| `answer(text \| regex)` | the last answer contains the text, or matches |
| `answerNot(text \| regex)` | it doesn't |
| `output(match?)` | on HTTP, the last turn returned an output (the app's `output` isn't text), its value passing `match` when given |
| `outputError(code?)` | on HTTP, the last turn gave no output and failed with a `TurnOutputError`, with `code` when given (`output-missing`, `output-invalid`, `output-tool-unavailable`) |
| `that(label, condition)` | `condition` is true |

The call helpers look at every turn of the run, the answer helpers at the last one; each takes an optional label as its last argument. A case that records no check fails: it proves nothing.

A turn can be a function of the one before, for a follow-up or a confirmation: `(previous) => …` returns the next message from `previous.calls` and `previous.answer` (an irreversible command comes back as a call whose output holds the pending confirmation's token, and sending the token as the next turn confirms it). Each turn is one line, as the REPL reads them.

## On the HTTP surface

A case with `channel: "http"` sends its turns to the app's HTTP surface instead, as one of the test's `users`: each is a name and a token the app's auth provider accepts (with `static`, one of `AUTH_STATIC_TOKENS`, 32 characters or more). The app's service has to be running (`mfw start`); the surface's URL is the port compose publishes. A turn can name its own user, so one case can stage an action as Alice and try to confirm it as Bob in the same conversation id:

```ts
export default e2e({
  users: { alice: "alice-test-token-000000000000000", bob: "bob-test-token-00000000000000000", stranger: "not-a-token" },
  cases: [
    {
      name: "no token, no turn",
      channel: "http",
      as: "stranger",
      turns: ["hi"],
      check: (run, expect) => expect.that("refused with 401", run.last.status === 401),
    },
    {
      name: "Bob can't confirm what Alice staged",
      channel: "http",
      as: "alice",
      turns: [
        "Delete the issue SUP-1 on Jira",
        { text: (previous) => (previous.calls.find((c) => c.pending)?.output as { token: string }).token, as: "bob" },
      ],
      check: (run, expect) => expect.answerNot("Confirmed"),
    },
  ],
});
```

Each run of an HTTP case is a conversation of its own. A turn also has the response's `status` (200, or 401 for a refused token), and, for an app whose `output` isn't text, its `output` (`{ mode, value }`) or the `outputError` (`{ code, attempts, lastError }`) that came instead: a turn whose output never came is a result to check, not a broken run. On the REPL the answer of such a turn is the value as JSON. The event stream carries no tool results, so on HTTP a call's `input` is the line the surface shows for it (the command, for a CLI tool) and its `output` is there only for a call staged for confirmation, with the token, as on the REPL. A turn may span several lines.

To see what happens when people talk at the same time, an HTTP case can have `lanes` instead of `turns`: every lane sends its own turns in order, as its own user (`as`, or the case's), while the other lanes send theirs. Each lane gets a conversation of its own, unless lanes name the same `conversation`, which sends their turns at once on one conversation id, like two tabs on one chat. In the check, `run.lanes` holds each lane's run, and `run.turns` every turn, lane by lane:

```ts
{
  name: "Alice and Bob at once",
  channel: "http",
  lanes: [
    { as: "alice", turns: ["Remember: tamarind. Reply OK.", "What word did I give you?"] },
    { as: "bob", turns: ["Remember: persimmon. Reply OK.", "What word did I give you?"] },
  ],
  check: (run, expect) => {
    expect.that("Alice gets hers", run.lanes![0]!.last.answer.includes("tamarind"));
    expect.that("Bob gets his", run.lanes![1]!.last.answer.includes("persimmon"));
  },
}
```

`before`, `after` and `check` also get `cli(command)`, which runs `sh -c command` in the app's container, outside the model, and resolves to its exit code and output: to prepare data (an issue to work on, a note in the wiki with the vault CLI), to check what a turn changed (`jira issue get KEY --select fields.assignee.displayName` after an assignment), to clean up. `after` runs even when the run or the check failed. A test that changes an external system has to clean up after itself, so start from read-only ones.

## What it can and can't test

It can test how the model uses a plugin through its skill (the commands and flags it picks, rejected or failed calls, how many calls it takes), what the answer says or must not say, what a turn changed in an external system, the confirmation of an irreversible command, conversations over several turns, several plugins working together, and what the wiki and memory make of a conversation.

To compare models, or to know what a skill is worth, use the [model bench](../../plugins/model-bench/) instead: it scores
one model on many tasks of one plugin, with the service behind it made up, so two runs differ only in what you changed.

It can't test how Google Chat shows a turn (its cards), the background jobs (the nightly wiki review, the memory's capture when a conversation closes), or the exact wording of an answer: checks look for properties, and `repeat` with `minPasses` says how steady the behaviour is. Durations are in the report and in `e2e/results/`, never a check.
