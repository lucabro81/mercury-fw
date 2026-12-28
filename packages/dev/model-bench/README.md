# Model bench

Scores how a model copes with a task in a [Mercury](https://github.com/lucabro81/mercury-fw) app. You pick a suite, a list of requests with what a good answer has to do, and a model; the bench sends each request to the model as a real Mercury turn, with the plugins the suite needs, and counts how many it got right. The services behind the plugins (a Jira, your own API) are made up by the suite, so nothing reaches a real one and every model gets the same data.

It answers questions like: does this model cope with my plugin? Is the [skill](https://lucabro81.github.io/mercury-fw/concepts/plugins/) I wrote for it worth having? What do I lose with a smaller model? It can also have [SkillOpt](https://github.com/microsoft/SkillOpt) rewrite a skill until the model does better with it.

It isn't [`mfw e2e`](https://lucabro81.github.io/mercury-fw/in-production/testing/), which checks your whole app against its real services. The bench looks at one model on one suite, many tasks at a time, to get a number you can compare.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/model-bench/).

## Contents

- [Adding it](#adding-it)
- [The first run](#the-first-run)
- [Commands](#commands)
- [Setups: which skills the model has](#setups-which-skills-the-model-has)
- [Reading a scorecard](#reading-a-scorecard)
- [Comparing two runs](#comparing-two-runs)
- [Writing a suite](#writing-a-suite)
- [Fixtures, for a plugin that runs a CLI](#fixtures-for-a-plugin-that-runs-a-cli)
- [Tasks and checks](#tasks-and-checks)
- [What a run is and isn't](#what-a-run-is-and-isnt)
- [Training a skill](#training-a-skill)
- [Adopting a trained skill](#adopting-a-trained-skill)
- [Measuring a difference](#measuring-a-difference)
- [Publishing a suite](#publishing-a-suite)
- [In production](#in-production)

## Adding it

`mfw create --packages model-bench` adds it to a new app, in the list's Development group. In an app you already have:

1. Install it as a development dependency, at the version of the app's other framework packages:

   ```bash
   bun add -d @mercury-fw/model-bench
   ```

2. Add a suite. A published one is a package, such as [the Jira suite](../bench-jira) (`bun add -d @mercury-fw/bench-jira`); one of your own is a folder in the app's `bench/` (see [Writing a suite](#writing-a-suite)).
3. Export the models to score from `bench/models.ts`, each under a key of your choice, declared on a server from a provider package as in the app's config:

   ```ts title="bench/models.ts"
   import { ollama } from "@mercury-fw/provider-ollama";

   const local = ollama({ name: "local", host: "http://localhost:11434" });

   export default {
     "qwen3.8": local.model("qwen3.8:27b"),
     gemma4: local.model("gemma4:31b", { think: false }),
   };
   ```

   Write the server's `host` as your machine reaches it: the bench runs on your machine, not in the app's container, so `host.docker.internal` doesn't go here, and the app's `OLLAMA_HOST` doesn't reach the bench either (see [Writing a suite](#writing-a-suite)). `think: false` is for a model that doesn't reason; `temperature`, `topP` and `topK` are optional, and left out they're the model's own. A vLLM server is declared the same way with [`@mercury-fw/provider-vllm`](../../providers/provider-vllm), with its key as `apiKey`: `VLLM_HOST` and `VLLM_API_KEY` don't reach the bench either. A model the file declares wrong (a name missing, a value out of its range) stops the bench before anything runs, the same check the app's start makes.
4. Keep that file out of git, since everyone has their own models: `bench/models.ts` in the app's `.gitignore`. An app `mfw create` makes now has the line already; an older one has `bench/models.yaml` there, to change.

Everything the bench keeps is in the app's `bench/` folder: your suites, `models.ts`, and the results in `bench/results/`, which the bench keeps out of git by itself.

## The first run

With the Jira suite installed, three tasks on one model:

```bash
bunx mfw bench run jira --models qwen3.8 --task count-web-open list-ops-open issue-link
```

The bench says how many tasks it's about to run and roughly how long they take, prints a line as each one ends, then the scorecard (see [Reading a scorecard](#reading-a-scorecard)). What happened in each task (every check, passed or not) is in the `.txt` file in `bench/results/jira-<time>/`. A whole suite takes a while: 133 tasks at 40 seconds each are an hour and a half.

## Commands

`mfw bench` has three commands, all run on your machine from the app's folder. `--help` after any of them lists its options.

### `mfw bench run <suites> --models <keys>`

```bash
bunx mfw bench run jira --models qwen3.8
bunx mfw bench run jira --models qwen3.8 --split test --repeat 3
bunx mfw bench run jira --models qwen3.8 --task count-web-open move-close --out bench/results/try
```

Sends every task of the suite once, or `--repeat` times. `--split` takes only the tasks of one split (see [Tasks and checks](#tasks-and-checks)), `--task` only the ones named, in that order. Before the first task it checks everything that can fail on the input (the suite, the models, the setups, each model's endpoint, the output folder), so a mistake stops it at once instead of an hour in.

A launch can also cover several combinations, for one of two questions:

```bash
# Where each model copes: several suites, every skill on.
bunx mfw bench run jira,orders --models qwen3.8,gemma4 --repeat 3

# How much a skill weighs on a task: one suite, the setups listed one by one.
bunx mfw bench run jira --models qwen3.8,gemma4 --setup jira=on --setup jira=off --repeat 3
```

Combinations run one after the other (suite, then model, then setup), and a summary table closes the launch, with no score summed across suites: their tasks and difficulty differ, so any weight would be arbitrary. With several suites `--setup`, `--split` and `--task` are refused, since each suite runs whole. The second launch above is 4 combinations of 133 tasks 3 times: 18 hours at 40 seconds a task.

The results go to `--out`, by default a new folder in `bench/results/` named after the suites and the time, as two files per combination. `<suite>__<model>__<setup>.json` is what `compare` reads: the run's conditions and every task's result. `<suite>__<model>__<setup>.txt` is for you: each task with its checks, what the suite's stand-ins couldn't answer, then the scorecard.

The same command on the same `--out` resumes a run that was cut short: a task already done is skipped, one that couldn't run (an endpoint that went down, say) runs again. A file made under other conditions stops the run before any task, naming the file. So does one made on uncommitted changes or in an app without git, since nothing shows the same code would be running.

It exits 1 when no task ran or one couldn't run at all: a plugin that didn't load, a model that stopped answering. A task that ran and failed its checks is a score, not an error.

### `mfw bench compare <a> <b>`

How two runs of a suite differ, from their JSON files: see [Comparing two runs](#comparing-two-runs).

### `mfw bench train <suite> --model <key>`

Has SkillOpt improve a skill on the suite's tasks: see [Training a skill](#training-a-skill).

## Setups: which skills the model has

A setup says which skills the model has in a run. Every skill of the suite's plugins is on unless the setup names it, so the normal case needs no setup at all.

```bash
--setup jira=off                                # the model never learns the skill exists
--setup jira=bench/results/jira-try-1/SKILL.md  # a candidate in its place
--setup jira=off,confluence=on                  # several skills in one setup, on a suite that has both
```

`off` builds the plugin without the skill: the model has its tool and the CLI's `--help`, and has to cope. It's how a skill's weight is measured, and that's what it's for. A candidate is its body alone, or a whole `SKILL.md` whose name and description are the skill's own (the description isn't trained, since it decides whether the model loads the skill at all, so a candidate with another one is refused). Skills go by name, so a plugin with several has each one turned off or replaced on its own.

Each `--setup` is one setup, and several are run in their order; there's no automatic product of skill states, which grows as 2ⁿ: write the 3 or 4 combinations that matter. A skill the suite doesn't have, a skill named twice in a setup, or two setups saying the same thing (`jira=on` and none at all are the same) stop the run before any task.

## Reading a scorecard

```
Suite jira · qwen3.8 = qwen3.8:27b (Q4_K_M, think on, default sampling)
Skills: jira on · 133 tasks × 3 repeats · commit db7ff1c

Type          Tasks  Success         Always ✓  Mixed  Always ✗  Soft  Time/task
count            20  92% [86–97]           17      3         0   97%        28s
transition       18  70% [58–81]            9      7         2   88%        44s
──────────────────────────────────────────────────────────────────────────────
Total           133  84% [80–88]           98     28         7   93%        40s

Unstable (mixed): move-close (1/3), assign-surname (2/3) … and 26 more
Never solved: move-blocked, count-empty-sprint … and 5 more
Validity: 0 requests without an answer · 0 tasks that couldn't run
```

The first two lines are the run's conditions, so the card reads the same pasted anywhere. What's known of the model's weights comes after its name: the quantization, when the server says it (Ollama), and where the weights come from (vLLM: `weights Qwen/Qwen3.8-27B-FP8`). Then a row per task type and the total:

- **Success** is the share of tasks solved whole, every check passed, averaged over the repeats; the brackets are its 95% interval, from a bootstrap over the tasks.
- **Always ✓, Mixed, Always ✗** put each task in a box by its repeats: solved every time, solved sometimes, never solved. Many in the first box is a model that's strong and reliable on that kind of task; many in the second, one that can do it but can't be trusted to. Always ✓ divided by Tasks is what τ-bench calls pass^k. With one repeat every task is in the first box or the last, so Mixed needs `--repeat 2` or more.
- **Soft** is the share of checks passed. A task with four checks, three of them passed, scores 0 in Success and 75% in Soft. Read it next to Success: both high, the model does it; Success low and Soft high, it gets close and misses a detail (a number, a field); both low, it's on the wrong track. It depends on how many checks a task has and how they're written, so it compares between models on the same suite, never between suites.
- **Time/task** is the mean seconds a task took, turns and post-turn work included.

Below the table come the unstable tasks and the ones never solved (the first five; the rest are in the JSON), then the validity line. Requests the suite's stand-ins had no answer for, or tasks that couldn't run, mean the scores say as much about the suite or the endpoint as about the model: fill the suite's holes, or fix the endpoint, before reading them. The `.txt` file names each of those requests. The card ends with a short legend of its columns, the same as above.

## Comparing two runs

```bash
bunx mfw bench compare bench/results/dec/jira__qwen3.8__jira-on.json bench/results/dec/jira__gemma4__jira-on.json
bunx mfw bench compare bench/results/dec/jira__qwen3.8__jira-on.json bench/results/dec/jira__qwen3.8__jira-off.json
```

`compare` takes two combinations' files, A and B, that differ in exactly one thing: the model (its name, its provider, its endpoint, its settings, its quantization or where its weights come from, as the provider reports them; the key is a name only) or the skills. It refuses two runs that differ in both, two runs on another commit of the app (its `bun.lock` says which packages ran), another suite or another version of it, and any run made on uncommitted changes or without git, since then no commit says which code ran: commit, then run. A plugin of yours git doesn't track yet counts as an uncommitted change. Two runs that differ in nothing are an A/A comparison, the noise alone, and it says so.

It describes, it doesn't rank. It prints what A and B are, their cards side by side on the tasks they have in common, then how many points of tasks B solves more or fewer than A with the bounds of that difference, by the procedure in [Measuring a difference](#measuring-a-difference): "On the jira suite, with the same setup: B solves 12.0 points more than A, at least +5.0 (95% bounds +5.0 to +19.0): beyond the noise", beyond the noise only when the bounds don't include zero, "can't be told apart" otherwise. Which model or skill fits is the reader's call, and the answer holds for that suite and that setup only. After the verdict come the difference per task type, the tasks that changed box (always ✓ to mixed is a task where B became unstable), and the tasks only one run had, left out.

It warns when fewer than 30 tasks are in common (too few to tell a difference from noise), when tasks were run a different number of times (a run cut short weighs its tasks unevenly), when results of tasks that couldn't run were counted as failures, and, when B is a candidate skill against another body, when the tasks aren't all from the test split.

## Writing a suite

A suite is a folder in the app's `bench/` with an `index.ts`, and its name is the folder's: `bench/orders/index.ts` is run with `mfw bench run orders`. Every folder there with an `index.ts` is a suite, so code your suites share goes in a file, or in a folder without one. It says what Mercury is made of for its tasks, what stands in for the real services, and the tasks.

Say the app has a plugin of its own, `orders`, made with `mfw plugin create tool orders`: its `orders_list` tool asks the company's API for the orders, and `orders_delete` deletes one once the person confirms. The plugin takes the client it calls the API with as an option, so the suite hands it one of its own:

```ts title="bench/orders/index.ts"
import { defineSuite } from "@mercury-fw/model-bench";
import { ordersPlugin } from "../../plugins/orders/index.ts";

export default defineSuite({
  compose: ({ miss }) => ({
    plugins: [
      ordersPlugin({
        client: {
          list: async () => [
            { id: "1041", title: "Printer, late" },
            { id: "1042", title: "Desk lamp, shipped" },
          ],
          remove: async (id) => {
            miss(`DELETE /items/${id}`);
            throw new Error("the suite's API can't delete");
          },
        },
      }),
    ],
  }),
  tasks: [
    {
      id: "late-order",
      split: "test",
      taskType: "list",
      turns: ["Which order is late?"],
      check: (run, expect) => {
        expect.call("orders_list");
        expect.answer(/printer/i);
      },
    },
    {
      id: "delete-asks-first",
      split: "test",
      taskType: "delete",
      turns: ["Delete the desk lamp order."],
      check: (run, expect) => {
        expect.call("orders_delete", (c) => c.pending && (c.input as { id: string }).id === "1042", "stages the right deletion");
      },
    },
  ],
});
```

The plugin's code runs for real: only the API behind it is made up. `mfw bench run orders --models qwen3.8 --setup orders=on --setup orders=off` then says how much its skill is worth.

`compose` is called anew for every task, so nothing a task changes reaches the next one. It gets three things:

- `miss(what)` says that your stand-in got a request it has no answer for. The report lists it, because it's a hole in the suite and not the model's mistake: without it you'd read a low score and blame the model.
- `runCli` is a fake command line for a plugin that runs a CLI (see [Fixtures](#fixtures-for-a-plugin-that-runs-a-cli)).
- `dir` is a folder of the task's own, removed when the task ends. Use it for a plugin that keeps files. Only name paths in it: the bench also calls `compose` to read the plugins' skills, when there's no folder.

It returns what Mercury is made of, and nothing is added to it:

- `plugins`, wrapped as the app's config wraps them, since a formatter changes what the model gets.
- `conversation`, the plugin that remembers the turns before (`conversationWindow({ reopen: false })`, from [`@mercury-fw/conversation-window`](../../memory/conversation-window)). **A suite with tasks of more than one turn needs it**: without it each turn reads only itself. [`contextFiles`](../../memory/context-files) goes here too, to measure that instead.
- `vectorIndex`, `conversationStore` and `embedding`, for a plugin that needs a store. They're the fields of the same name of an app's config, with stand-ins of your own. The suite declares the embedding model itself, on a server of its own (`ollama({ name, host }).embedding(...)`), with the address in `host` or as `OLLAMA_HOST` in the suite's `env`: the app's environment doesn't reach a run. When that's the server the model runs on, the two share it, with the limits `models.ts` gives it. The same goes for a plugin's own model in a suite, and a suite's server with the name of one in `models.ts` is told apart in the log as `<name> (the suite's)`.

**A run never sees the app's environment variables**, nor your shell's: with a real key at hand, a suite that forgot to fake a call would reach the real service. A variable a plugin reads goes in the suite's `env`, with a made-up value (the Jira plugin doesn't load without the site its links point to):

```ts
env: { JIRA_SITE_URL: "https://example.atlassian.net" },
```

A suite's own tests run with the app's `bun test`. They're worth having on the stand-in: check that what your tasks expect is what the made-up data says.

## Fixtures, for a plugin that runs a CLI

A plugin built on a command-line tool takes the function that runs it (`createJiraPlugin({ runCliFn: runCli })`), and the suite's `fixtures` say what the fake one answers: a list, or a function making a fresh one for each task when the fixtures hold state (an issue a command moves).

A fixture answers one command, matched on the parsed argv and not on the line, because the model writes the same command many ways (flag order, quoting, `--flag=value`):

```ts
{
  command: ["issue", "search"],
  flags: { "--select": /issues\.key/, "--page-token": false },
  result: { ok: true, data: { isLast: true, issues: [{ key: "KAN-1" }] } },
}
```

`command` is the leading tokens, `args` conditions on the positionals after it, `flags` conditions on flags (`true` present, `false` absent, a string the exact value, a pattern the value matching), and `result` what the CLI answers, a failure included (`{ ok: false, error, exitCode: 3 }` is a CLI that isn't logged in). `binary` (`"jira"`) makes a fixture answer that CLI only, wherever it's installed, so a suite with two CLI plugins can tell their commands apart; without it a fixture answers any. The first fixture that matches wins: a task's own `fixtures` come before the suite's, so a task can make the same command answer differently.

`result` can also be a function of the call (`{ args, positionals, flags }`), to answer the way the CLI would: apply `--select`, page a search, change what a later command reads. A function returning `undefined` passes the command on to the next fixture, and to the misses when none answers: that's how a fixture says "I can't answer this" (a JQL clause it doesn't read, say) instead of making an answer up.

A command no fixture answers fails the way a CLI fails an unknown command (exit code 2), and the scorecard's validity line counts it. A run with commands left unanswered says more about the fixtures than about the model, so fill those holes before reading the scores.

The matcher knows no CLI's schema, so it reads an argv by shape: a token starting with `--` (or `-` and a letter) is a flag, the token after it is its value unless it's a flag itself, anything else is a positional. A flag that takes no value goes in the fixture's `switches` (`switches: ["--unassign"]`), or `--unassign KAN-4` reads KAN-4 as its value. A repeated flag keeps its last value, and a global flag before the subcommand breaks the `command` match. When a command the model wrote reasonably shows up unanswered for one of these, fix the fixture instead of reading it as the model's mistake. Each answer is a fresh copy of the fixture's `result`, so nothing a turn does to it reaches the next task.

## Tasks and checks

A task is written as an e2e case is: `turns` sent in one conversation (a turn can be a function of the one before it), and a `check(run, expect)` with the same `expect` as [`mfw e2e`](https://lucabro81.github.io/mercury-fw/in-production/testing/). `run.skills` gives each skill's state in the run (`on`, `off`, or `candidate`, still a skill to load), so a check about a skill follows the setup: Jira's "loads the jira skill" only asks for it when the skill is there, or every task of a `jira=off` run would fail on it whatever the model did. It also has an `id` (it names files, so letters, digits, `.`, `_` and `-`), a `split` (`train`, `val` or `test`) and a `taskType`, the kind of task, a row of the scorecard. `files` puts files in the task's folder before its first turn, by their path in it: with `wiki({ vaultPath: join(dir, "wiki") })` among the plugins, `files: { "wiki/curated/projects.md": "The shop is WEB." }` is a note the wiki already has. A path outside the folder (absolute, or with `..`) is refused before any task runs. A task can also have `fixtures` of its own, tried before the suite's.

The splits matter for training: SkillOpt edits a skill on the `train` tasks and keeps an edit by the `val` ones, so only the `test` tasks, which it never sees, tell whether the skill got better. A suite you only score models on can put everything in `test`.

A result's `hard` is 1 when every check passed and 0 otherwise, its `soft` the fraction that passed. A task that checks nothing scores 0, and so does one whose turn fails (the error is in the result). A task needs at least one turn and its first one written as text (a function turn gets the turn before it), and `--task` refuses an id named twice. Checks on the answer's exact wording make a noisy score, so check calls, their arguments and the facts the answer has to contain.

## What a run is and isn't

A turn runs as the operator (the terminal's principal) in a one-to-one conversation, which gets every plugin acting as Mercury under its own tool names. A person on a channel gets the plugin acting as them, and in a shared space the multi-user prompt, so the context a model is scored in is close to production but not identical.

The rest of the turn is the real one, a plugin's post-processing (Jira's issue lists) and its work after the turn included.

Mercury is made of what the suite composes and nothing else. Your app's persona, its other plugins and what its context adds aren't there, so a score says how the model copes with the suite's plugins, not with the whole app.

Confirmations aren't part of a run. On the terminal a pasted token goes to the confirm store before the model sees it; here every turn goes to the model. A task about an irreversible command ends where the model's part ends: the command staged (a `pending` call) and the token kept out of the answer.

For the same reason a plugin acting as the person never asks anyone to log in: the operator's turns act as Mercury, so a skill's rule about a person's login link has nothing to be scored on here.

A turn's answer is the model's text, as in `mfw e2e`: a list the model shows with `present` is appended to the reply but isn't part of the answer, so check the `present` call rather than the list in the answer.

## Training a skill

```bash
bunx mfw bench train jira --model qwen3.8
bunx mfw bench train jira --model qwen3.8 --skill jira --config my-training.yaml --out bench/results/jira-try-1
```

`train` needs [uv](https://docs.astral.sh/uv/) installed, the only command that does: it fetches SkillOpt, at the one commit the bench was tested with, and the Python it runs on, nothing installed globally.

It has SkillOpt edit a skill's body, a few bounded edits at a time, on the suite's tasks. `--model` is the model the skill runs on, by its key in `bench/models.ts`; `--skill` the skill to train, needed only when the suite's plugins have more than one. Each step runs a batch of train tasks with the current skill, has a model (the optimizer) read the conversations and propose edits, applies them, and keeps the result only if its score on the val split is strictly higher. The test split stays out of training: SkillOpt's own test run at the end is off (`eval_test: false`), since judging the trained skill is `compare`'s job. The description in the frontmatter never changes: it decides whether the model loads the skill at all, and changing it is another experiment.

Every rollout is a `run` of this bench, the candidate in a `--setup`, so each task in a batch, and every val task at every step, is a real turn on the model: with Jira's 46 train and 31 val tasks, an epoch of batches of 8 is 6 steps of 8 train and 31 val tasks, about 230 turns, two and a half hours at 40 seconds a turn.

The output folder (a new one in `bench/results/` by default; an existing one must be empty, since SkillOpt would resume from what's there) gets:

- `SKILL.md`, the trained skill: SkillOpt's best body, its own marked blocks taken out, the skill's name and description put back;
- `skillopt/`, SkillOpt's run: `best_skill.md`, every version of the skill, each step's rollouts and edits, `history.json`, the test results;
- what SkillOpt was given: `skill_init.md` (the current body), `splits/` (the tasks), `skillopt-config.yaml`.

The settings are the bench's own defaults (`skillopt-defaults.yaml` in the package), small on purpose (2 epochs, batches of 8, at most 3 edits a step, the gate on `soft`, SkillOpt's extra rollouts off, 2 parallel optimizer calls for one Ollama), then the model, then `--config` on top. Keys and meanings are SkillOpt's own. The `env` section is the bench's and a `--config` can't change it.

**The optimizer is the model the skill runs on**, unless `--config` says otherwise: SkillOpt's OpenAI-compatible backend on the endpoint the model's server gives (Ollama's `<host>/v1`); a server that gives none needs `model.openai_compatible_base_url` in `--config`. A stronger model usually writes better edits; any OpenAI-compatible endpoint works, a local one or a hosted one with its key:

```yaml
model:
  optimizer: gpt-5.5
  optimizer_openai_compatible_base_url: https://api.example.com/v1
  optimizer_openai_compatible_model: gpt-5.5
  optimizer_openai_compatible_api_key: sk-...
```

SkillOpt never calls the target model here: the rollouts are this bench's, on `--model`.

An API key never goes into the output folder: `train` takes every `*openai_compatible_api_key` out of the config it writes and hands it to SkillOpt as the environment variable SkillOpt reads it from (`OPTIMIZER_OPENAI_COMPATIBLE_API_KEY` for `optimizer_openai_compatible_api_key`). Keep a `--config` with a key out of git too.

A task that couldn't run during a training (a stalled model, an unreachable endpoint) counts as failed in that rollout, as in `run`: it lowers the score of whichever skill it ran with, and the gate can reject or accept an edit because of it. Its conversation says it couldn't run, so the optimizer doesn't learn from it, but a training on an endpoint that keeps failing is noise: watch `skillopt/` for rollouts full of them.

`train` exits with SkillOpt's exit code, and writes no `SKILL.md` when SkillOpt failed.

## Adopting a trained skill

A trained skill goes into a plugin by hand, like any change:

1. Run the original and the trained skill on the test split, at least 3 times each (`mfw bench run jira --models <key> --split test --repeat 3 --setup jira=on --setup jira=bench/results/jira-try-1/SKILL.md`), and `compare` the two files. Only "B solves more" is a reason to go on.
2. Try the trained skill on the real service: copy it into your plugin and run [`mfw e2e`](https://lucabro81.github.io/mercury-fw/in-production/testing/).
3. Read it. Take out rules that only fit the suite (a project key, a person's name, a count) and anything that contradicts the rest of the skill.
4. Commit it with the comparison in the message. For a plugin that isn't yours, propose it in a pull request with the same numbers.

## Measuring a difference

Two runs differ by more than chance only if the difference beats the model's own noise: the same model and skill on the same tasks don't score the same twice. So a difference is measured, not read off one run. `compare` does what this section describes; this is why it does it that way, and how much data it takes.

**Keep everything but the one variable fixed.** Same suite and commit (the stand-ins, the tasks, the checks and the Mercury code a turn goes through), and then either the same model (name, weights, quantization, settings) or the same skills. If anything else changes, both sides run again: a run from before a fixture fix isn't comparable with one after it.

**Judge a trained skill on the test split only.** SkillOpt edits the skill on train tasks and accepts edits by their val score, so on those two a trained skill looks better than it is.

**Run each side several times on every task**, a task's score being the fraction of its runs that passed, then pair the two sides task by task: the difference is the mean of the per-task differences. Its uncertainty comes from resampling the tasks (a bootstrap over tasks, not over runs, since the runs of one task aren't independent of each other), and a difference is claimed only when its one-sided 95% bound is beyond zero. Short of that the honest answer is "can't be told apart", whatever the mean says. Report the difference per task type too, and every task that changed box: a skill that fixes counts and breaks transitions isn't a better skill.

**Check the procedure on itself first.** Compare a run with a second run of the same model and skills: it has to come out as no difference. If it doesn't, the tasks or the checks are noisier than the numbers below assume.

How many tasks and runs that takes comes from a simulation of exactly this comparison ([`scripts/bench-power.ts`](../../../scripts/bench-power.ts)). Its numbers hold under its assumptions: every task's pass rate drawn from a Beta with the baseline as mean and a low concentration (2, so tasks differ a lot, some always passing and some rarely), runs independent of each other, a real difference spread over the tasks in proportion to how often they fail, 400 bootstrap resamples. They haven't been checked against a real A/A comparison yet, which is the first thing to run on a suite. The share of comparisons that see a real difference, with 3 runs per side:

| test tasks | baseline 90%, +5 points | +10 | baseline 70%, +5 | +10 | +15 |
|---|---|---|---|---|---|
| 16 | 25% | 64% | 22% | 39% | 61% |
| 30 | 41% | 95% | 21% | 54% | 86% |
| 50 | 58% | 100% | 31% | 75% | 96% |
| 80 | 77% | 100% | 44% | 89% | 100% |
| 120 | 90% | 100% | 56% | 97% | 100% |

With no real difference the comparison claims one 3 to 9% of the time across the table's settings, around the 5% it's built for (the bootstrap gets a little loose with few tasks). With 5 runs instead of 3, 50 tasks at a 70% baseline see +10 points 92% of the time; with a single run, 37%.

What that means for a suite:

- **At least 50 tasks compared, 3 runs per side** to tell a 10-point difference from noise. That's the minimum for any claim. Under 30 tasks no number of runs makes it reliable (16 tasks with 5 runs see +10 points about half the time at a 70% baseline).
- **At least 80 tasks with 5 runs, or 120 with 3,** to claim a difference as small as 5 points, and that only near a 90% baseline: at 70% even those see a 5-point difference only about 60% of the time, and a smaller one isn't worth measuring.
- **At least 30 val tasks** for training. SkillOpt accepts an edit when its val score is strictly higher in one run, so with few val tasks it accepts noise as progress.
- **Tasks a model fails sometimes.** A task every model always passes adds nothing but runtime. A suite meant to tell models or skills apart wants a baseline between 60% and 80%: near 100% there's no room left to measure.
- **The time it takes.** A task costs about 40 seconds on `qwen3.8:27b` (most take 15 to 30, a few over a minute when the model wanders), so 50 tasks, 3 runs, two sides is about 3 hours and a half, and 80 tasks with 5 runs about 9.

## Publishing a suite

A suite can be a package, for a plugin others install. Its `package.json` declares the suite's name and its module, and the bench finds it among the app's dependencies:

```json title="package.json"
"mercury": {
  "bench": { "suite": "orders", "entry": "./index.ts" },
  "needs": ["bench"]
}
```

The name is what people type after `mfw bench run`. Two suites with one name in an app, whether its own or its packages', stop the bench: it couldn't tell which one you meant.

Put the plugin among the suite's `dependencies`, so a model can be scored on it in an app that doesn't use it, and keep the two at the same version: a suite's checks are written for the tools its plugin has. `@mercury-fw/model-bench` goes in `peerDependencies`. [The Jira suite](../bench-jira) is the worked example.

## In production

Nothing: it's a development dependency, which the app's image installs without, and `mfw bench` runs on your machine.
