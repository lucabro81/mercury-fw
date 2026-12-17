# The Jira suite

The suite [the model bench](../model-bench) scores a model on Jira with: 133 requests a person would make about their issues ("How many open issues are there in WEB?", "Close WEB-10, it's fixed."), in English and Italian, each with what a good answer has to do. The Jira behind them is made up, so nothing reaches yours, no login is needed and every model gets the same issues.

On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/plugins/bench-jira/).

## Contents

- [Adding it](#adding-it)
- [What it measures](#what-it-measures)
- [How it's made](#how-its-made)
- [In production](#in-production)

## Adding it

`mfw create --packages bench-jira` adds it to a new app, and the bench with it. In an app you already have:

```bash
bun add -d @mercury-fw/model-bench @mercury-fw/bench-jira
```

Then export your models from `bench/models.ts` ([how](../model-bench#adding-it)) and run it:

```bash
bunx mfw bench run jira --models qwen3.8
```

The suite brings [the Jira plugin](../../tools/plugin-jira) it's written for, so the app doesn't have to use it. When it does, keep the two at the same version: they're released together, because the suite checks the commands that very plugin gives the model.

Bun may say it blocked the Jira plugin's install script. Leave it blocked unless the app uses the plugin: the script downloads the `jira` command, which the suite replaces with a fake one.

## What it measures

Whether a model searches Jira the way the plugin's skill teaches: the right JQL (Jira's query language), only the fields it needs, every page of a long list, a person found by first name before searching their issues. Also whether it shows a list instead of typing it out, moves the right issue to the right status, waits for a confirmation before deleting, and asks when a request isn't clear.

The tasks are split for training: 46 `train`, 31 `val`, 56 `test`. Ten of them are conversations of several turns ("Show me the open issues in WEB.", then "Which of those are Marco's?"), and three start with a note in the wiki saying what people call a project.

To know how much the plugin's skill is worth on your model, run the suite with and without it:

```bash
bunx mfw bench run jira --models qwen3.8 --setup jira=on --setup jira=off
```

## How it's made

It's also the worked example of a suite, if you're [writing your own](../model-bench#writing-a-suite) for a plugin that runs a CLI. `world.ts` is the made-up Jira, made anew for every task, and `jql.ts` a small evaluator of JQL, so a search finds what it would really find. `jira-cli.ts` prints the way the real `jira` does. The tasks are in `tasks-basic.ts` and `tasks-hard.ts`, their checks in `checks.ts`, and `index.ts` puts it together: the Jira plugin with its formatter, a wiki and the conversation.

The fake command answers `--help` only for the commands whose help was recorded from the real one (search, get, create, transition, assign, comment add, delete). Any other shows up in the report as a request without an answer.

## In production

Nothing: it's a development dependency, which the app's image installs without.
