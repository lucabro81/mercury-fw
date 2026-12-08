# Model bench

Scores how a model copes with a task, as real Mercury turns: a suite of tasks runs on the core composed with only the plugins the task needs, their CLIs replaced by fixtures that answer for them, so nothing reaches a real service and the same task gets the same data every time. Each run gives the model a scorecard that means something on its own (100% is the most it can get), and two runs can be compared when exactly one thing differs between them: the model, or a skill (on, off, or a candidate in its place). `train` has [SkillOpt](https://github.com/microsoft/SkillOpt) improve a skill on the same tasks.

It's private: it lives in this repo, works on the plugins in this repo, and never goes to npm.

## Contents

- [Before you start](#before-you-start)
- [Running a suite](#running-a-suite)
- [Several models, suites or setups at once](#several-models-suites-or-setups-at-once)
- [Setups: which skills the model has](#setups-which-skills-the-model-has)
- [Reading a scorecard](#reading-a-scorecard)
- [Comparing two runs](#comparing-two-runs)
- [What a run is and isn't](#what-a-run-is-and-isnt)
- [Writing a suite](#writing-a-suite)
- [Fixtures](#fixtures)
- [Tasks and scores](#tasks-and-scores)
- [Training a skill](#training-a-skill)
- [Adopting a trained skill](#adopting-a-trained-skill)
- [Measuring a difference](#measuring-a-difference)
- [SkillOpt](#skillopt)

## Before you start

- An Ollama-compatible endpoint with the models you want to score pulled.
- `bun install` done at the repo's root.
- For `train`, `update-skillopt` and `bun run test:python`, [uv](https://docs.astral.sh/uv/): it fetches SkillOpt and the Python it runs on by itself, nothing installed globally. `run` and `compare` don't need it.
- `models.example.yaml` copied to `models.yaml` in this folder, with your models in it (it isn't versioned: everyone lists their own). Each entry has a key, the one `--models` names it by, and takes `model` (its name on the endpoint), `host` (the endpoint), `think` (`false` for a model without Ollama's extended thinking, `true` by default) and the sampling an instance sets, `temperature`, `topP` and `topK` (left out, the model's own values apply). A field it doesn't know is refused, since a typo would silently run the model's default.
- `.env.example` copied to `.env` in this folder: `QDRANT_URL` points somewhere that refuses at once (memory beyond the conversation fails soft, and nothing waits on it), and the variables a suite's plugins need to build (`JIRA_SITE_URL` for Jira) can be any value, since their CLI never runs.

Every command below runs from `apps/model-bench`: Bun reads `.env` from the folder the command runs in.

## Running a suite

```bash
bun src/bin.ts run jira --models qwen3.8
bun src/bin.ts run jira --models qwen3.8 --split test --repeat 3
bun src/bin.ts run jira --models qwen3.8 --task count-web-open move-close --out results/try
```

A suite is a task written so it can be measured: the requests sent to the model, the checks that decide whether it did them right, and the made-up world it works in (the plugins it needs and the fixtures standing in for their services). Suites live in `suites/`, one folder each; `jira` is 133 tasks on the Jira plugin, split in `train`, `val` and `test`.

`run` sends every task of the suite (or those of `--split`, or those named by `--task`, in that order) once, or `--repeat` times, and prints the scorecard (see [Reading a scorecard](#reading-a-scorecard)). Before the first task it checks everything that can fail on the input (the suite, the models, the setups, each model's endpoint through `/api/show`, the output folder), so a mistake stops it at once instead of an hour in.

The results go to `--out` (by default a new folder under `results/`, named after the suites and the time; `results/` is ignored by git), a pair of files per combination of suite, model and setup: `<suite>__<model>__<setup>.json`, which `compare` reads, and `<suite>__<model>__<setup>.txt`, every task with its checks and the commands no fixture answered, then the scorecard. The JSON holds the run's conditions, the repo's commit and whether its tracked files had changes, the model (its key, name, endpoint, settings, and the quantization and capabilities its endpoint reports), each skill's state (`off`, or a hash of the body that ran) and a hash of the suite's folder (tests left out), and it's rewritten as each task ends.

So a run cut short keeps what it did, and running the same command on the same `--out` resumes it: a finished combination is skipped, a partial one runs only the task and repeat pairs it's missing, and the tasks that couldn't run (an endpoint that went down, say) count as missing and run again, since they're no score. A file made under other conditions (another commit, other settings, another skill body) stops the run before any task, naming the file: use another `--out`, or remove it. So does a file made on a tree with uncommitted changes, which can't be resumed at all (its commit isn't the code that ran, so nothing shows the rerun runs the same code), and a file holding results this run doesn't ask for: resuming takes the same `--task`, `--split` and `--repeat`.

The process runs with a throwaway home folder, so composing Mercury never links anything into yours, and each task gets a fresh conversation on a throwaway vault, removed when the task ends (a run interrupted with Ctrl-C leaves both in the system's temp folder).

It exits 1 when no task ran or a task couldn't run at all: a plugin that didn't load (the core skips a plugin whose build fails, so without this check the tasks would run without its tool), a model that stopped sending (the core's stall watchdog, `TURN_STALL_TIMEOUT_MS`), an unreachable endpoint. A task that ran and failed its checks is a score, not an error, and exits 0.

`--skillopt-out <dir>` writes what SkillOpt reads of the run instead (see [SkillOpt](#skillopt)), takes one combination and no `--repeat`, and writes no `--out` of its own unless one is given; `train` uses it, a person doesn't need to.

## Several models, suites or setups at once

A launch has one purpose, and it's one of two:

```bash
# Where each model copes: several suites, every skill on.
bun src/bin.ts run jira,confluence --models qwen3.8,gemma4 --repeat 3

# How much a skill weighs on a task: one suite, the setups listed one by one.
bun src/bin.ts run jira --models qwen3.8,gemma4 --setup jira=on --setup jira=off --repeat 3
```

Every combination runs one after the other (suite, then model, then setup), since the endpoint is one, and every model gets the same setups, so their runs stay comparable by construction. With several suites `--setup`, `--split` and `--task` are refused: each suite runs every task with all its skills on. A suite named twice, a suite (or split) with no task to run, and two combinations that would write to the same file (model keys that differ only in punctuation, say) stop the run before any task too.

Before starting, `run` says how many combinations and task runs there are and roughly how long they'll take (40 seconds a task, until the first tasks give a real mean), then prints a line as each task ends, with where it is and the time left. A launch like the second one above on the Jira suite is 4 combinations of 133 tasks 3 times, about 1600 turns: 18 hours at 40 seconds a task. After the last combination comes a summary table, a row per combination, with no score summed across suites (their tasks and difficulty differ, and any weight would be arbitrary).

## Setups: which skills the model has

A setup says which skills the model has in a run. Every skill of the suite's plugins is on unless the setup names it, so the normal case needs no setup at all.

```bash
--setup jira=off                          # the model never learns the skill exists
--setup jira=results/jira-try-1/SKILL.md  # a candidate in its place
--setup jira=off,confluence=on            # several skills in one setup, on a suite that has both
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
Validity: 0 commands without a fixture · 0 tasks that couldn't run
```

The first two lines are the run's conditions, so the card reads the same pasted anywhere. Then a row per task type and the total:

- **Success** is the share of tasks solved whole, every check passed, averaged over the repeats; the brackets are its 95% interval, from a bootstrap over the tasks.
- **Always ✓, Mixed, Always ✗** put each task in a box by its repeats: solved every time, solved sometimes, never solved. Many in the first box is a model that's strong and reliable on that kind of task; many in the second, one that can do it but can't be trusted to. Always ✓ divided by Tasks is what τ-bench calls pass^k. With one repeat every task is in the first box or the last, so Mixed needs `--repeat 2` or more.
- **Soft** is the share of checks passed. A task with four checks, three of them passed, scores 0 in Success and 75% in Soft. Read it next to Success: both high, the model does it; Success low and Soft high, it gets close and misses a detail (a number, a field); both low, it's on the wrong track. It depends on how many checks a task has and how they're written, so it compares between models on the same suite, never between suites.
- **Time/task** is the mean seconds a task took, turns and post-turn work included.

Below the table come the unstable tasks and the ones never solved (the first five; the rest are in the JSON), then the validity line. Commands no fixture answered, or tasks that couldn't run, mean the scores say as much about the suite or the endpoint as about the model: fill the fixtures' holes, or fix the endpoint, before reading them. The card ends with a short legend of its columns, the same as above.

## Comparing two runs

```bash
bun src/bin.ts compare results/dec/jira__qwen3.8__jira-on.json results/dec/jira__gemma4__jira-on.json
bun src/bin.ts compare results/dec/jira__qwen3.8__jira-on.json results/dec/jira__qwen3.8__jira-off.json
```

`compare` takes two combinations' files, A and B, that differ in exactly one thing: the model (its name, endpoint, settings or quantization; the key is a name only) or the skills. It refuses two runs that differ in both, two runs on another commit, another suite or another version of it, and any run made on a tree with changes, since its commit isn't the code that ran: commit, then run. Two runs that differ in nothing are an A/A comparison, the noise alone, and it says so.

It describes, it doesn't rank. It prints what A and B are, their cards side by side on the tasks they have in common, then how many points of tasks B solves more or fewer than A with the bounds of that difference, by the procedure in [Measuring a difference](#measuring-a-difference): "On the jira suite, with the same setup: B solves 12.0 points more than A, at least +5.0 (95% bounds +5.0 to +19.0): beyond the noise", beyond the noise only when the bounds don't include zero, "can't be told apart" otherwise. Which model or skill fits is the reader's call, and the answer holds for that suite and that setup only. After the verdict come the difference per task type, the tasks that changed box (always ✓ to mixed is a task where B became unstable), and the tasks only one run had, left out.

It warns when fewer than 30 tasks are in common (too few to tell a difference from noise), when tasks were run a different number of times (a run cut short weighs its tasks unevenly), when results of tasks that couldn't run were counted as failures, and, when B is a candidate skill against another body, when the tasks aren't all from the test split.

## What a run is and isn't

A turn runs as the operator (the terminal's principal) in a one-to-one conversation, which gets every plugin acting as Mercury under its own tool names. A person on a channel gets the plugin acting as them, and in a shared space the multi-user prompt, so the context a model is scored in is close to production but not identical.

The rest of the turn is the real one, post-turn work included: the tool corrections still run after a turn with a failed call (a model call of their own, and a write to Qdrant that fails against `QDRANT_URL`), and so does a plugin's post-processing (Jira's issue lists).

Confirmations aren't part of a run. On the terminal a pasted token goes to the confirm store before the model sees it; here every turn goes to the model. A task about an irreversible command ends where the model's part ends: the command staged (a `pending` call) and the token kept out of the answer.

For the same reason a plugin acting as the person never asks anyone to log in: the operator's turns act as Mercury, so a skill's rule about a person's login link has nothing to be scored on here.

A turn's answer is the model's text, as in `mfw e2e`: a list the model shows with `present` is appended to the reply but isn't part of the answer, so check the `present` call rather than the list in the answer.

## Writing a suite

A suite is a folder in `suites/` whose `index.ts` default-exports a `Suite` (`src/contract.ts`):

- `plugins(runCliFn)`, the plugins the task needs, built on the CLI runner the bench hands in and wrapped the way an app's `mercury.config.ts` wraps them (Jira's goes behind the formatter with the rule `mfw create` writes, or its lists have no `displayRef` to `present`); their skills are the ones a setup turns on or off;
- `fixtures`, what that runner answers: a list, or a function making a fresh one for each task when the fixtures hold state;
- `tasks`.

A suite imports the plugins by package name (`@mercury-fw/plugin-jira`, a dependency of this app) and the contract and the check types (`Call`, `Expect`, `Run`) from `../../src/contract.ts`; this app's typecheck and tests cover the folder. Jira's (`suites/jira/`) is the worked example: a made-up Jira (`world.ts`) with a small JQL evaluator (`jql.ts`), printed the way the real CLI prints (`jira-cli.ts`), the tasks (`tasks-basic.ts`, `tasks-hard.ts`) and what they check (`checks.ts`), gathered in `index.ts`; `facts.test.ts` holds the expected counts, issue sets and created keys of the tasks it lists against the made-up Jira, with a reference run of the right search or create for each. Its fixtures answer `--help` only for the commands whose help was recorded from the real CLI (search, get, create, transition, assign, comment add, delete): asking for any other shows up as unmatched.

## Fixtures

A fixture answers one command, matched on the parsed argv and not on the line, because the model writes the same command many ways (flag order, quoting, `--flag=value`):

```ts
{
  command: ["issue", "search"],
  flags: { "--select": /issues\.key/, "--page-token": false },
  result: { ok: true, data: { isLast: true, issues: [{ key: "KAN-1" }] } },
}
```

`command` is the leading tokens, `args` conditions on the positionals after it, `flags` conditions on flags (`true` present, `false` absent, a string the exact value, a pattern the value matching), and `result` what the CLI answers, a failure included (`{ ok: false, error, exitCode: 3 }` is a CLI that isn't logged in). `binary` (`"jira"`) makes a fixture answer that CLI only, wherever it's installed, so a suite with two CLI plugins can tell their commands apart; without it a fixture answers any. The first fixture that matches wins: a task's own `fixtures` come before the suite's, so a task can make the same command answer differently.

`result` can also be a function of the call (`{ args, positionals, flags }`), to answer the way the CLI would: apply `--select`, page a search, change what a later command reads. A function returning `undefined` passes the command on to the next fixture, and to the unmatched ones when none answers: that's how a fixture says "I can't answer this" (a JQL clause it doesn't read, say) instead of making an answer up.

A command no fixture answers fails the way a CLI fails an unknown command (exit code 2), and the scorecard's validity line counts it. A run with unmatched commands says more about the fixtures than about the model, so fill those holes before reading the scores.

The matcher knows no CLI's schema, so it reads an argv by shape: a token starting with `--` (or `-` and a letter) is a flag, the token after it is its value unless it's a flag itself, anything else is a positional. A flag that takes no value goes in the fixture's `switches` (`switches: ["--unassign"]`), or `--unassign KAN-4` reads KAN-4 as its value. A repeated flag keeps its last value, and a global flag before the subcommand breaks the `command` match. When a command the model wrote reasonably shows up as unmatched for one of these, fix the fixture instead of reading it as the model's mistake. Each answer is a fresh copy of the fixture's `result`, so nothing a turn does to it reaches the next task.

## Tasks and scores

A task is an e2e case run on fixtures: `turns` sent in one conversation (a turn can be a function of the one before it), and a `check(run, expect)` with the same `expect` as [`mfw e2e`](../cli/README.md). `run.skills` gives each skill's state in the run (`on`, `off`, or `candidate`, still a skill to load), so a check about a skill follows the setup: Jira's "loads the jira skill" only asks for it when the skill is there, or every task of a `jira=off` run would fail on it whatever the model did. It also has an `id` (it names files, so letters, digits, `.`, `_` and `-`), a `split` (`train`, `val` or `test`) and a `taskType`, the kind of task, a row of the scorecard. `vault` puts notes in the task's throwaway wiki before its first turn, by vault-relative path (`vault: { "curated/projects.md": "The shop is WEB." }`), for a task about what the wiki already knows; a path outside the vault (absolute, or with `..`) is refused before any task runs.

A result's `hard` is 1 when every check passed and 0 otherwise, its `soft` the fraction that passed. A task that checks nothing scores 0, and so does one whose turn fails (the error is in the result). A task needs at least one turn and its first one written as text (a function turn gets the turn before it), and `--task` refuses an id named twice. Checks on the answer's exact wording make a noisy score, so check calls, their arguments and the facts the answer has to contain.

## Training a skill

```bash
bun src/bin.ts train jira --model qwen3.8
bun src/bin.ts train jira --model qwen3.8 --skill jira --config my-training.yaml --out results/jira-try-1
```

`train` has SkillOpt edit a skill's body, a few bounded edits at a time, on the suite's tasks. `--model` is the model the skill runs on, by its key in `models.yaml`; `--skill` the skill to train, needed only when the suite's plugins have more than one. Each step runs a batch of train tasks with the current skill, has a model (the optimizer) read the conversations and propose edits, applies them, and keeps the result only if its score on the val split is strictly higher. The test split stays out of training: SkillOpt's own test run at the end is off (`eval_test: false`), since judging the trained skill is `compare`'s job. The description in the frontmatter never changes: it decides whether the model loads the skill at all, and changing it is another experiment.

Every rollout is a `run` of this bench, the candidate in a `--setup`, so each task in a batch, and every val task at every step, is a real turn on the model: with Jira's 46 train and 31 val tasks, an epoch of batches of 8 is 6 steps of 8 train and 31 val tasks, about 230 turns, two and a half hours at 40 seconds a turn.

The output folder (a new one under `results/` by default; an existing one must be empty, since SkillOpt would resume from what's there) gets:

- `SKILL.md`, the trained skill: SkillOpt's best body, its own marked blocks taken out, the skill's name and description put back;
- `skillopt/`, SkillOpt's run: `best_skill.md`, every version of the skill, each step's rollouts and edits, `history.json`, the test results;
- what SkillOpt was given: `skill_init.md` (the current body), `splits/` (the tasks), `skillopt-config.yaml`.

The settings are `skillopt-defaults.yaml`, small on purpose (2 epochs, batches of 8, at most 3 edits a step, the gate on `soft`, SkillOpt's extra rollouts off, 2 parallel optimizer calls for one Ollama), then the model, then `--config` on top. Keys and meanings are SkillOpt's own. The `env` section is the bench's and a `--config` can't change it.

**The optimizer is the model the skill runs on**, unless `--config` says otherwise: SkillOpt's OpenAI-compatible backend on the model's endpoint (`<host>/v1`). A stronger model usually writes better edits; any OpenAI-compatible endpoint works, a local one or a hosted one with its key:

```yaml
model:
  optimizer: gpt-5.5
  optimizer_openai_compatible_base_url: https://api.example.com/v1
  optimizer_openai_compatible_model: gpt-5.5
  optimizer_openai_compatible_api_key: sk-...
```

SkillOpt never calls the target model here: the rollouts are this bench's, on `--model`.

An API key never goes into the output folder: `train` takes every `*openai_compatible_api_key` out of the config it writes and hands it to SkillOpt as the environment variable SkillOpt reads it from (`OPTIMIZER_OPENAI_COMPATIBLE_API_KEY` for `optimizer_openai_compatible_api_key`). Keep a `--config` with a key outside the repo too.

A task that couldn't run during a training (a stalled model, an unreachable endpoint) counts as failed in that rollout, as in `run`: it lowers the score of whichever skill it ran with, and the gate can reject or accept an edit because of it. Its conversation says it couldn't run, so the optimizer doesn't learn from it, but a training on an endpoint that keeps failing is noise: watch `skillopt/` for rollouts full of them.

`train` exits with SkillOpt's exit code, and writes no `SKILL.md` when SkillOpt failed.

## Adopting a trained skill

A trained skill goes into a plugin by hand, like any change:

1. Run the original and the trained skill on the test split, at least 3 times each (`run jira --models <key> --split test --repeat 3 --setup jira=on --setup jira=results/jira-try-1/SKILL.md`), and `compare` the two files. Only "B solves more" is a reason to go on.
2. Try the trained skill on the real service: copy it into the plugin in a test bed app (`apps/testbed/README.md`) and run `mfw e2e` there.
3. Read it. Take out rules that only fit the suite (a project key, a person's name, a count) and anything that contradicts the rest of the skill.
4. Open a PR on the plugin with its changeset, the comparison in the description.

## Measuring a difference

Two runs differ by more than chance only if the difference beats the model's own noise: the same model and skill on the same tasks don't score the same twice. So a difference is measured, not read off one run. `compare` does what this section describes; this is why it does it that way, and how much data it takes.

**Keep everything but the one variable fixed.** Same suite and commit (the fixtures, the tasks, the checks and the Mercury code a turn goes through), and then either the same model (name, weights, quantization, settings) or the same skills. If anything else changes, both sides run again: a run from before a fixture fix isn't comparable with one after it.

**Judge a trained skill on the test split only.** SkillOpt edits the skill on train tasks and accepts edits by their val score, so on those two a trained skill looks better than it is.

**Run each side several times on every task**, a task's score being the fraction of its runs that passed, then pair the two sides task by task: the difference is the mean of the per-task differences. Its uncertainty comes from resampling the tasks (a bootstrap over tasks, not over runs, since the runs of one task aren't independent of each other), and a difference is claimed only when its one-sided 95% bound is beyond zero. Short of that the honest answer is "can't be told apart", whatever the mean says. Report the difference per task type too, and every task that changed box: a skill that fixes counts and breaks transitions isn't a better skill.

**Check the procedure on itself first.** Compare a run with a second run of the same model and skills: it has to come out as no difference. If it doesn't, the tasks or the checks are noisier than the numbers below assume.

How many tasks and runs that takes comes from `bun scripts/power.ts`, a simulation of exactly this comparison. Its numbers hold under its assumptions: every task's pass rate drawn from a Beta with the baseline as mean and a low concentration (2, so tasks differ a lot, some always passing and some rarely), runs independent of each other, a real difference spread over the tasks in proportion to how often they fail, 400 bootstrap resamples. They haven't been checked against a real A/A comparison yet, which is the first thing to run on a suite. The share of comparisons that see a real difference, with 3 runs per side:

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
- **Tasks a model fails sometimes.** A task every model always passes adds nothing but runtime. A suite meant to tell models or skills apart wants a baseline between 60% and 80%: near 100% there's no room left to measure. Jira's first run (2026-10-18, `qwen3.8:27b`, the suite as it was then) passed 127 of 128 tasks once the checks it showed to be wrong were fixed; the suite has changed since (the user search, ORDER BY, EMPTY, tighter checks), so that figure isn't its current baseline until it runs again.
- **The time it takes.** A task costs about 40 seconds on `qwen3.8:27b` (most take 15 to 30, a few over a minute when the model wanders), so 50 tasks, 3 runs, two sides is about 3 hours and a half, and 80 tasks with 5 runs about 9.

## SkillOpt

SkillOpt is never installed or vendored: `train` runs it with uv at the commit pinned in `skillopt.json` (`uv run --with git+<repository>@<commit>`), on Python 3.12, which uv fetches too.

SkillOpt knows only its own benchmarks, and a new one is an environment adapter registered in its CLIs. The adapter is `python/` (`mercury_skillopt`), installed next to SkillOpt for the run: `python -m mercury_skillopt train` adds it to SkillOpt's registry and hands over to SkillOpt's own `main()`, since SkillOpt has no plugin mechanism. The adapter holds no logic: a rollout runs `model-bench run <suite> --models <key> --setup <skill>=<candidate> --task <ids> --skillopt-out <dir>`, and this bench writes what SkillOpt reads there (`src/skillopt-out.ts`), the conversation its optimizer reflects on (each turn's message, the tool calls with their output cut at 4000 characters, the answer, then the checks) and each task's score.

The adapter relies on parts of SkillOpt that aren't a public API (its CLIs' registries, the base classes' methods), so moving the pin goes through a check:

```bash
bun src/bin.ts update-skillopt                 # latest main
bun src/bin.ts update-skillopt --ref v0.2.0    # a tag, a branch or a full commit
```

It moves the pin only after the adapter's smoke check (`python -m mercury_skillopt smoke`) and the adapter's tests pass on the new commit; otherwise the pin stays where it was.

The adapter's tests run inside the pinned SkillOpt, with a stand-in harness and a stand-in model, a whole training included:

```bash
bun run test:python
```

They need uv, so they're kept out of `bun run test`; CI runs them in a job of their own on every pull request (`.github/workflows/ci.yml`).
