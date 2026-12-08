/**
 * Before `astro dev` and `astro build`: writes the catalog's pages,
 * `src/content/docs/plugins/<slug>.md`, one per package an app can add or
 * remove, from each package's README (`readmePage`). The folder's Markdown
 * pages are generated, so the ones written before are removed first and git
 * ignores them; the catalog's index, `index.mdx`, is the folder's only
 * hand-written page.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { repoCatalog } from "../src/lib/catalog-data.ts";
import { readmePage } from "../src/lib/readme-page.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
const OUT = join(import.meta.dir, "..", "src", "content", "docs", "plugins");

const catalog = repoCatalog();
const pages = new Map(catalog.map((p) => [relative(ROOT, p.path), p.slug]));

for (const file of readdirSync(OUT)) if (file.endsWith(".md")) rmSync(join(OUT, file));

for (const pkg of catalog) {
  const readme = join(pkg.path, "README.md");
  if (!existsSync(readme)) throw new Error(`catalog: ${pkg.package} has no README.md`);
  const page = readmePage(readFileSync(readme, "utf8"), { pkg, repoPath: relative(ROOT, pkg.path), pageOf: (folder) => pages.get(folder) });
  writeFileSync(join(OUT, `${pkg.slug}.md`), page);
}
console.log(`[docs] ${catalog.length} catalog pages written`);
