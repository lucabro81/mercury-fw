import { describe, expect, test } from "bun:test";
import type { Root, RootContent, Table, TableCell } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { CatalogPackage } from "./catalog.ts";

/** A node's text as a reader sees it: inline code's value, nothing of an HTML node (a browser shows no tag). */
const toText = (node: RootContent | TableCell): string =>
  node.type === "html"
    ? ""
    : "value" in node && typeof node.value === "string"
    ? node.value
    : "children" in node
      ? (node.children as RootContent[]).map(toText).join("")
      : "";
import { readmePage, type ReadmeContext } from "./readme-page.ts";

const jira: CatalogPackage = {
  package: "@mercury-fw/plugin-jira",
  slug: "plugin-jira",
  bucket: "tools",
  group: "Tools",
  version: "0.8.1",
  description: "Searches, reads and changes Jira issues.",
  env: [
    { name: "JIRA_SITE_URL", description: "the Jira site the links point to", required: true },
    { name: "JIRA_LIMIT", description: "How many issues at most", required: false, example: "50" },
  ],
  commands: [],
  needs: [],
  uses: [],
  provides: [],
  path: "/repo/packages/tools/plugin-jira",
};

/** The site's pages of some packages, by repo-relative folder. */
const PAGES: Record<string, string> = {
  "packages/tools/plugin-jira": "plugins/plugin-jira/",
  "packages/auth/auth-oidc": "plugins/auth-oidc/",
  "packages/directories/directory-static": "plugins/directory-static/",
  "packages/libs/utils": "your-plugins/libraries/utils/",
};

const ctx = (pkg: CatalogPackage = jira, page = `plugins/${pkg.slug}/`): ReadmeContext => ({
  pkg,
  page,
  repoPath: `packages/${pkg.bucket}/${pkg.slug}`,
  pageOf: (folder) => PAGES[folder],
});

const README = `# Jira

The agent works on Jira through the \`jira\` tool.

On Mercury's documentation site: [Jira](https://lucabro81.github.io/mercury-fw/plugins/plugin-jira/).

## Contents

- [Adding it](#adding-it)
- [In production](#in-production)

## Adding it

Read [Context](https://lucabro81.github.io/mercury-fw/concepts/context/) first, then [the OIDC provider](../../auth/auth-oidc),
[the directory](../../directories/directory-static/README.md#roles), [the core](../../libs/core/README.md#how-it-remembers),
[the allowlist](./jira.json), [a section](#in-production) and [Atlassian](https://developer.atlassian.com/).

## In production

Nothing more.
`;

/** The page's frontmatter and body. */
const split = (page: string) => {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(page);
  if (!m) throw new Error(`no frontmatter in:\n${page}`);
  return { frontmatter: m[1]!, body: m[2]! };
};

describe("readmePage", () => {
  test("the README's title and the package's description make the frontmatter, and the title leaves the body", () => {
    const { frontmatter, body } = split(readmePage(README, ctx()));
    expect(frontmatter).toBe('title: "Jira"\ndescription: "Searches, reads and changes Jira issues."');
    expect(body).not.toContain("# Jira");
  });

  test("a title or description with quotes stays valid YAML", () => {
    const { frontmatter } = split(readmePage('# The "best" one\n\nIntro.\n', ctx({ ...jira, description: 'It\'s "quoted".', env: [] })));
    expect(frontmatter).toBe('title: "The \\"best\\" one"\ndescription: "It\'s \\"quoted\\"."');
  });

  test("the Contents section goes, the sections after it stay", () => {
    const { body } = split(readmePage(README, ctx()));
    expect(body).not.toContain("## Contents");
    expect(body).not.toContain("[Adding it](#adding-it)");
    expect(body).toContain("## Adding it");
    expect(body).toContain("## In production\n\nNothing more.");
  });

  test("the paragraph pointing to the package's own page on the site goes", () => {
    const { body } = split(readmePage(README, ctx()));
    expect(body).not.toContain("documentation site");
  });

  test("a link to the site becomes relative to the page", () => {
    expect(readmePage(README, ctx())).toContain("[Context](../../concepts/context/)");
  });

  test("a link to another catalog package's folder or README becomes its page, the anchor kept", () => {
    const page = readmePage(README, ctx());
    expect(page).toContain("[the OIDC provider](../auth-oidc/)");
    expect(page).toContain("[the directory](../directory-static/#roles)");
  });

  test("a link to any other file of the repo goes to GitHub", () => {
    const page = readmePage(README, ctx());
    expect(page).toContain("[the core](https://github.com/lucabro81/mercury-fw/blob/main/packages/libs/core/README.md#how-it-remembers)");
    expect(page).toContain("[the allowlist](https://github.com/lucabro81/mercury-fw/blob/main/packages/tools/plugin-jira/jira.json)");
  });

  test("a link to a folder outside the catalog goes to GitHub's tree", () => {
    expect(readmePage("# X\n\nSee [cli-engine](../../libs/cli-engine).\n", ctx())).toContain(
      "[cli-engine](https://github.com/lucabro81/mercury-fw/tree/main/packages/libs/cli-engine)",
    );
  });

  test("a page deeper in the site links relative to its own address", () => {
    const kit: CatalogPackage = { ...jira, package: "@mercury-fw/kit", slug: "kit", bucket: "libs", env: [], commands: [] };
    const page = readmePage(
      "# Kit\n\nThe contracts. On Mercury's documentation site: [its page](https://lucabro81.github.io/mercury-fw/your-plugins/libraries/kit/).\n\nSee [Context](https://lucabro81.github.io/mercury-fw/concepts/context/), [utils](../utils) and [Jira](../../tools/plugin-jira#logins).\n",
      ctx(kit, "your-plugins/libraries/kit/"),
    );
    expect(page).toContain("[Context](../../../concepts/context/)");
    expect(page).toContain("[utils](../utils/)");
    expect(page).toContain("[Jira](../../../plugins/plugin-jira/#logins)");
    expect(page).not.toContain("its page");
    expect(readmePage("# K\n\nThe [home](https://lucabro81.github.io/mercury-fw/).\n", ctx(kit, "your-plugins/libraries/kit/"))).toContain("[home](../../../)");
  });

  test("anchors and other sites are left as they are", () => {
    const page = readmePage(README, ctx());
    expect(page).toContain("[a section](#in-production)");
    expect(page).toContain("[Atlassian](https://developer.atlassian.com/)");
  });

  // The image installs without devDependencies: a plain bun add would put the bench in it.
  test("a package for development only is added as a devDependency", () => {
    const bench = { ...jira, package: "@mercury-fw/model-bench", slug: "model-bench", bucket: "dev", group: "Development" };
    expect(split(readmePage(README, ctx(bench))).body).toContain("```bash\nbun add -d @mercury-fw/model-bench\n```");
  });

  test("the facts come right after the intro: package, version, bun add, variables", () => {
    const { body } = split(readmePage(README, ctx()));
    const intro = body.indexOf("The agent works on Jira");
    const facts = body.indexOf("**Package**");
    const adding = body.indexOf("## Adding it");
    expect(intro).toBeGreaterThanOrEqual(0);
    expect(facts).toBeGreaterThan(intro);
    expect(adding).toBeGreaterThan(facts);
    expect(body).toContain("**Package** [`@mercury-fw/plugin-jira`](https://www.npmjs.com/package/@mercury-fw/plugin-jira), **version** 0.8.1");
    expect(body).toContain("```bash\nbun add @mercury-fw/plugin-jira\n```");
    expect(body).toContain("| `JIRA_SITE_URL` | Required: the Jira site the links point to |");
    expect(body).toContain("| `JIRA_LIMIT` | How many issues at most (e.g. `50`) |");
  });

  // Guards against a description's `<site>` read as an HTML tag (and dropped),
  // and a `|` ending the table's cell.
  test("a variable's description is shown as written, angle brackets and pipes included", () => {
    const description = "the site (https://<site>.example.com), a|b";
    const page = readmePage(README, ctx({ ...jira, env: [{ name: "X_URL", description, required: true }] }));
    const tree = unified().use(remarkParse).use(remarkGfm).parse(split(page).body) as Root;
    const table = tree.children.find((n) => n.type === "table") as Table;
    expect(table.children[1]!.children.map((cell) => toText(cell))).toEqual(["X_URL", `Required: ${description}`]);
  });

  test("a package never published says so instead of a version", () => {
    expect(readmePage(README, ctx({ ...jira, version: null }))).toContain("**version** not published yet");
  });

  test("no variables, no table; no commands, no commands", () => {
    const page = readmePage(README, ctx({ ...jira, env: [] }));
    expect(page).not.toContain("| Variable |");
    expect(page).not.toContain("**Commands**");
  });

  test("a package's commands are listed with a link to their section and to the CLI's reference", () => {
    const page = readmePage(
      "# Wiki\n\nThe team's notes.\n\n## Commands\n\nAll of them.\n",
      ctx({ ...jira, env: [], commands: [{ name: "vault", description: "maintains the wiki vault" }] }),
    );
    expect(page).toContain(
      "**Commands** ([below](#commands), and in [the CLI's reference](../../reference/cli/#commands-from-the-apps-packages)): `mfw vault`, maintains the wiki vault.",
    );
  });

  test("what it needs and uses, with the packages providing each, and what the app's config meets instead of a package", () => {
    const page = readmePage(
      README,
      ctx({
        ...jira,
        needs: [
          { name: "vectorIndex", packages: ["store-other", "store-qdrant"] },
          { name: "embedding", packages: [] },
        ],
        uses: [{ name: "wikiNotes", packages: ["wiki"] }],
      }),
    );
    expect(page).toContain(
      "**Needs** `vectorIndex` ([store-other](../store-other/), [store-qdrant](../store-qdrant/)); `embedding` (the app's embedding model, `models.embedding` in `mercury.config.ts`).",
    );
    expect(page).toContain("**Works with** `wikiNotes` ([wiki](../wiki/)).");
    expect(page).not.toContain("**Provides**");
  });

  test("what it provides, with the packages needing or using each; one nobody asks for alone", () => {
    const page = readmePage(
      README,
      ctx({
        ...jira,
        provides: [
          { name: "vectorIndex", packages: ["corrections", "memory"] },
          { name: "traceSink", packages: [] },
        ],
      }),
    );
    expect(page).toContain("**Provides** `vectorIndex`, for [corrections](../corrections/), [memory](../memory/); `traceSink`.");
    expect(page).not.toContain("**Needs**");
    expect(page).not.toContain("**Works with**");
  });

  test("the capabilities come after the variables, before the commands, all among the facts", () => {
    const { body } = split(
      readmePage(
        README,
        ctx({ ...jira, needs: [{ name: "auth", packages: ["auth-oidc"] }], commands: [{ name: "vault", description: "the vault" }] }),
      ),
    );
    const variables = body.indexOf("| `JIRA_SITE_URL`");
    const needs = body.indexOf("**Needs**");
    const commands = body.indexOf("**Commands**");
    expect(variables).toBeGreaterThan(0);
    expect(needs).toBeGreaterThan(variables);
    expect(commands).toBeGreaterThan(needs);
    expect(body.indexOf("## Adding it")).toBeGreaterThan(commands);
  });

  test("a README without a title stops the build, naming the package", () => {
    expect(() => readmePage("Intro only.\n", ctx())).toThrow("catalog: the README of @mercury-fw/plugin-jira has no # title");
  });

  test("a README without an intro paragraph before its first section stops the build", () => {
    expect(() => readmePage("# Jira\n\n## Adding it\n\nText.\n", ctx())).toThrow("catalog: the README of @mercury-fw/plugin-jira has no intro");
  });
});
