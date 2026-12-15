/**
 * A catalog package's page on the site, made from its README: the README's
 * title and the package's description as the frontmatter, its `## Contents`
 * dropped (the site has its own table of contents), the paragraph pointing
 * to this very page dropped, its links rewritten for where the page lives,
 * and the facts the package declares (npm package, version, `bun add`, the
 * variables of `mercury.env`, the capabilities of `mercury.needs`,
 * `mercury.uses` and `mercury.provides`, the commands of `mercury.commands`)
 * after the intro. The README stays the only source: nothing of the page is
 * written by hand.
 */
import type { Link, Paragraph, Root, RootContent } from "mdast";
import { posix } from "node:path";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { CONFIG_CAPABILITIES, type CatalogCapability, type CatalogPackage } from "./catalog.ts";

/** The site's address, as READMEs link to it. */
export const SITE = "https://lucabro81.github.io/mercury-fw/";

/** The repo on GitHub, for links to its files. */
const REPO = "https://github.com/lucabro81/mercury-fw";

/** What a page is made with besides the README. */
export type ReadmeContext = {
  pkg: CatalogPackage;
  /** The page's own address on the site, relative to its root (`plugins/plugin-jira/`). */
  page: string;
  /** The README's folder, relative to the repo (`packages/tools/plugin-jira`). */
  repoPath: string;
  /** The site address (as `page`) of a repo-relative folder's page, if it has one. */
  pageOf: (folder: string) => string | undefined;
};

const processor = () => unified().use(remarkParse).use(remarkGfm, { tablePipeAlign: false }).use(remarkStringify, { bullet: "-", fences: true });

/** Plain text of a node, for a title. */
function text(node: RootContent | Root): string {
  if ("value" in node && typeof node.value === "string") return node.value;
  if ("children" in node) return (node.children as RootContent[]).map(text).join("");
  return "";
}

/** `target`, an address relative to the site's root, as a link from the page at `page`. */
function fromPage(page: string, target: string): string {
  const [path = "", hash] = target.split(/(?=#)/);
  const relative = posix.relative(`/${page}`, `/${path}`);
  const folder = path === "" || path.endsWith("/");
  return `${relative === "" ? "./" : relative}${folder && relative !== "" ? "/" : ""}${hash ?? ""}`;
}

/** Where a README link points once the README is the page at `ctx.page`. */
function rewrite(url: string, ctx: ReadmeContext): string {
  if (url.startsWith(SITE)) return fromPage(ctx.page, url.slice(SITE.length));
  if (url.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("/")) return url;
  const hashAt = url.indexOf("#");
  const path = hashAt === -1 ? url : url.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : url.slice(hashAt);
  const target = posix.normalize(posix.join(ctx.repoPath, path)).replace(/\/$/, "");
  if (target.startsWith("..")) return url;
  const folder = posix.basename(target) === "README.md" ? posix.dirname(target) : target;
  const page = ctx.pageOf(folder);
  if (page !== undefined) return fromPage(ctx.page, page + hash);
  const kind = posix.extname(target) === "" ? "tree" : "blob";
  return `${REPO}/${kind}/main/${target}${hash}`;
}

/** `text` as Markdown that reads as written, in a table cell too: a backslash, `<` (a tag otherwise) and `|` (a cell's end) escaped. */
const cell = (text: string) => text.replace(/[\\<|]/g, (c) => `\\${c}`);

/** The facts the package declares, as Markdown, for the page at `page`. */
function facts(pkg: CatalogPackage, page: string): string {
  const lines = [
    `**Package** [\`${pkg.package}\`](https://www.npmjs.com/package/${pkg.package}), **version** ${pkg.version ?? "not published yet"}`,
    "",
    "```bash",
    `bun add ${pkg.bucket === "dev" ? "-d " : ""}${pkg.package}`,
    "```",
  ];
  if (pkg.env.length > 0) {
    lines.push("", "| Variable | What it is |", "| --- | --- |");
    for (const v of pkg.env) {
      lines.push(`| \`${v.name}\` | ${v.required ? "Required: " : ""}${cell(v.description)}${v.example ? ` (e.g. \`${v.example}\`)` : ""} |`);
    }
  }
  const links = (slugs: string[]) => slugs.map((slug) => `[${slug}](${fromPage(page, `plugins/${slug}/`)})`).join(", ");
  /** A capability the package needs or uses, with who provides it: the packages, or the app's config. */
  const provided = (c: CatalogCapability) => `\`${c.name}\` (${c.packages.length > 0 ? links(c.packages) : CONFIG_CAPABILITIES[c.name]})`;
  const capabilities: Array<[string, string]> = [];
  if (pkg.needs.length > 0) capabilities.push(["Needs", pkg.needs.map(provided).join("; ")]);
  if (pkg.uses.length > 0) capabilities.push(["Works with", pkg.uses.map(provided).join("; ")]);
  if (pkg.provides.length > 0) {
    capabilities.push(["Provides", pkg.provides.map((c) => `\`${c.name}\`${c.packages.length > 0 ? `, for ${links(c.packages)}` : ""}`).join("; ")]);
  }
  for (const [label, list] of capabilities) lines.push("", `**${label}** ${list}.`);
  if (pkg.commands.length > 0) {
    const list = pkg.commands.map((c) => `\`mfw ${c.name}\`, ${cell(c.description)}`).join("; ");
    lines.push(
      "",
      `**Commands** ([below](#commands), and in [the CLI's reference](${fromPage(page, "reference/cli/#commands-from-the-apps-packages")})): ${list}.`,
    );
  }
  return lines.join("\n");
}

/** Whether `node` is a paragraph linking to the page itself. */
function linksToItself(node: RootContent, page: string): boolean {
  if (node.type !== "paragraph") return false;
  let found = false;
  visit(node as Paragraph, "link", (link: Link) => {
    if (link.url.replace(/#.*$/, "") === `${SITE}${page}`) found = true;
  });
  return found;
}

/** The page's Markdown file, frontmatter included; throws when the README has no title or no intro. */
export function readmePage(readme: string, ctx: ReadmeContext): string {
  const { pkg } = ctx;
  const tree = processor().parse(readme) as Root;
  const titleAt = tree.children.findIndex((n) => n.type === "heading" && n.depth === 1);
  if (titleAt === -1) throw new Error(`catalog: the README of ${pkg.package} has no # title`);
  const title = text(tree.children[titleAt]!).trim();

  const body: RootContent[] = [];
  let skipping = false;
  for (const [i, node] of tree.children.entries()) {
    if (i === titleAt) continue;
    if (node.type === "heading" && node.depth <= 2) skipping = node.depth === 2 && text(node).trim() === "Contents";
    if (skipping || linksToItself(node, ctx.page)) continue;
    body.push(node);
  }

  const firstSection = body.findIndex((n) => n.type === "heading");
  const introEnd = firstSection === -1 ? body.length : firstSection;
  if (introEnd === 0) throw new Error(`catalog: the README of ${pkg.package} has no intro before its first section`);
  const root: Root = { type: "root", children: body };
  visit(root, ["link", "definition"], (node) => {
    const n = node as { url: string };
    n.url = rewrite(n.url, ctx);
  });
  // The facts' links are written for the page already, so they go in after the rewrite.
  const factNodes = (processor().parse(facts(pkg, ctx.page)) as Root).children;
  body.splice(introEnd, 0, ...factNodes);


  const frontmatter = `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(pkg.description)}\n---\n`;
  return frontmatter + processor().stringify(root);
}
