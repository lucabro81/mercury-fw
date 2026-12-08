/**
 * The Jira suite: the Jira plugin built on the bench's fake CLI, answered
 * from a made-up Jira (world.ts) made anew for every task, and the tasks a
 * model is scored on (tasks-basic.ts, tasks-hard.ts), checked with checks.ts.
 */
import { formatter, formatterPlugin } from "@mercury-fw/formatter";
import { createJiraPlugin, type JiraDisplays } from "@mercury-fw/plugin-jira";
import type { Suite } from "../../src/contract.ts";
import { BASIC_TASKS } from "./tasks-basic.ts";
import { HARD_TASKS } from "./tasks-hard.ts";
import { jiraFixtures, makeWorld } from "./world.ts";

/** One issue in a list, as `mfw create` writes the rule into a new app: without
 * a formatter the list has no rendered items, so no `displayRef` to present. */
const jiraIssueLine = (issue: JiraDisplays["issue-list"]) => `${issue.key} ${issue.status ? `[${issue.status}] ` : ""}${issue.summary}\n${issue.url}`;

export default {
  plugins: (runCliFn) => [formatterPlugin(createJiraPlugin({ runCliFn }), formatter<JiraDisplays>({ "issue-list": { item: jiraIssueLine, empty: "No matching issues." } }))],
  fixtures: () => jiraFixtures(makeWorld()),
  tasks: [...BASIC_TASKS, ...HARD_TASKS],
} satisfies Suite;

