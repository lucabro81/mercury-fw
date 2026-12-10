/**
 * The templates `mfw create` starts an app from: a selection over the catalog,
 * from the smallest app that answers (`minimal`, the HTTP channel and a static
 * token) to one with the whole memory (`complete`), and agents set up for a
 * task on top of it, each with a role for the persona, an e2e test checking
 * the agent does the task with the app's real model, and a section of the
 * app's README saying what it does and how to set it up. The ones with
 * tools also come as a variant keeping the conversation in files
 * (`<id>-context-files`, context-files in place of conversation-window),
 * right after them. Only `minimal`
 * asks the app's and the assistant's names, the role and the remote; the
 * others write their own. Written by hand, like the catalog;
 * `templates.test.ts` keeps them in step with it.
 */
import jiraAssistantE2e from "../template/templates/jira-assistant.e2e.ts.tpl" with { type: "text" };
import knowledgeBaseE2e from "../template/templates/knowledge-base.e2e.ts.tpl" with { type: "text" };
import webResearcherE2e from "../template/templates/web-researcher.e2e.ts.tpl" with { type: "text" };

export type Template = {
  id: string;
  title: string;
  /** One line, for the wizard and `mfw create --help`. */
  summary: string;
  /** Catalog ids: the packages the app is made of. */
  packages: string[];
  /** Whether the wizard asks the names, the role and the remote (with their defaults). */
  asks?: true;
  /** Completes "You are <name>, …" in the persona; the default role without one. */
  role?: string;
  /** `e2e/<id>.e2e.ts` in the app. */
  e2e?: string;
  /** A section of the app's README, starting with its title. */
  readme?: string;
  /** The template a variant is made from: its e2e test keeps the base's name, `e2e/<base>.e2e.ts`. */
  variantOf?: string;
};

/** `base` with the conversation in files: context-files in place of conversation-window, and everything else as in `base`. */
function contextFilesVariant(base: Template): Template {
  return {
    ...base,
    id: `${base.id}-context-files`,
    title: `${base.title}, context in files`,
    summary: `${base.summary}; tool outputs and older messages kept in files`,
    packages: base.packages.map((id) => (id === "conversation-window" ? "context-files" : id)),
    variantOf: base.id,
  };
}

/** The packages of the smallest app a host system can call: the HTTP channel and a static token. */
const MINIMAL = ["channel-http", "auth-static"];

/** The packages of an app with the whole memory, for people logging in. */
const COMPLETE = [
  "channel-http",
  "auth-oidc",
  "conversation-window",
  "wiki",
  "memory",
  "archive",
  "titles",
  "profile",
  "corrections",
  "store-qdrant",
  "trace-jsonl",
];

/** The whole memory, for people logging in. */
const COMPLETE_TEMPLATE: Template = {
  id: "complete",
  title: "Complete",
  summary: "people log in; it remembers them, keeps a wiki and learns from its mistakes (Qdrant)",
  packages: COMPLETE,
};

/** `complete` reading the team's Confluence. */
const KNOWLEDGE_BASE: Template = {
  id: "knowledge-base",
  title: "Team knowledge base",
  summary: "answers from the team's Confluence and wiki, naming the pages it used",
  role: "the team's knowledge assistant: you answer from the team's Confluence and wiki, and name the pages you used",
  packages: [...COMPLETE, "plugin-confluence"],
  e2e: knowledgeBaseE2e,
  readme: `## Team knowledge base

The app started as a knowledge assistant: it reads the team's Confluence (read-only) and keeps a wiki of what it learns, which it reviews every night.

- Confluence is reached through the \`confluence\` command-line tool, acting as the person who asks. Two logins are set up once, inside the app's container: \`mfw credentials setup @mercury-fw/plugin-confluence\` for the Service Account the terminal runs as (\`mfw repl\`, \`mfw e2e\`), and \`mfw credentials setup @mercury-fw/plugin-confluence --user-app\` for the app people log in through. People then log in from the link the agent sends them on the HTTP channel, which needs \`HTTP_SURFACE_PUBLIC_URL\`. The plugin's page on the documentation site has the details.
- \`mfw e2e e2e/knowledge-base.e2e.ts\` checks that the agent looks things up in Confluence before answering. Add cases with what your Confluence holds.
`,
};

/** `complete` working on the team's Jira. */
const JIRA_ASSISTANT: Template = {
  id: "jira-assistant",
  title: "Jira assistant",
  summary: "finds, reads and updates the team's Jira issues",
  role: "the team's project assistant: you find, read and update Jira issues for the people you talk to",
  packages: [...COMPLETE, "plugin-jira"],
  e2e: jiraAssistantE2e,
  readme: `## Jira assistant

The app started as a Jira assistant: it searches and reads issues, creates them, moves them, assigns them and comments on them; deleting one waits for the person's confirmation.

- \`JIRA_SITE_URL\` in \`.env\`: the Jira site the links point to.
- Jira is reached through the \`jira\` command-line tool, acting as the person who asks. Two logins are set up once, inside the app's container: \`mfw credentials setup @mercury-fw/plugin-jira\` for the Service Account the terminal runs as (\`mfw repl\`, \`mfw e2e\`), and \`mfw credentials setup @mercury-fw/plugin-jira --user-app\` for the app people log in through. People then log in from the link the agent sends them on the HTTP channel, which needs \`HTTP_SURFACE_PUBLIC_URL\`. The plugin's page on the documentation site has the details.
- \`mfw e2e e2e/jira-assistant.e2e.ts\` checks that the agent searches Jira the way its skill says. Add cases with what your Jira holds.
`,
};

/** `complete` searching the web through SearXNG. */
const WEB_RESEARCHER: Template = {
  id: "web-researcher",
  title: "Web researcher",
  summary: "searches the web and answers citing its sources",
  role: "a research assistant: you search the web and answer with links to the sources you read",
  packages: [...COMPLETE, "plugin-web-search", "web-search-searxng"],
  e2e: webResearcherE2e,
  readme: `## Web researcher

The app started as a research assistant: it searches the web through SearXNG, which runs next to it, reads the pages it finds and links them in its answers. A page on a site it hasn't read from before waits for the person's go.

- \`SEARXNG_SECRET\` in \`.env\`: any long random string (\`openssl rand -hex 32\`).
- \`mfw e2e e2e/web-researcher.e2e.ts\` checks that the agent searches before answering and links its source, or asks to open the page it would read it in.
`,
};

export const TEMPLATES: Template[] = [
  {
    id: "minimal",
    title: "Minimal",
    summary: "the HTTP channel and a static token: a system in front calls it, it remembers nothing",
    packages: MINIMAL,
    asks: true,
  },
  {
    id: "conversational",
    title: "Conversational",
    summary: "minimal, keeping the conversation going (no database)",
    packages: [...MINIMAL, "conversation-window"],
  },
  COMPLETE_TEMPLATE,
  contextFilesVariant(COMPLETE_TEMPLATE),
  KNOWLEDGE_BASE,
  contextFilesVariant(KNOWLEDGE_BASE),
  JIRA_ASSISTANT,
  contextFilesVariant(JIRA_ASSISTANT),
  WEB_RESEARCHER,
  contextFilesVariant(WEB_RESEARCHER),
];

/** The template with `id`, or undefined when there's none. */
export function findTemplate(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id);
}
