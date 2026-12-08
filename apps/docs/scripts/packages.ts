/**
 * Before `astro dev` and `astro build`: writes the catalog's pages,
 * `src/content/docs/plugins/<slug>.md`, one per package an app can add or
 * remove, and the libraries' pages for plugin authors,
 * `src/content/docs/your-plugins/libraries/<slug>.md`, from each package's
 * README (`readmePage`). Those Markdown pages are generated, so the ones
 * written before are removed first and git ignores them; the catalog's index,
 * `plugins/index.mdx`, is its folder's only hand-written page.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { repoCatalog, repoLibraries } from "../src/lib/catalog-data.ts";
import { readmePage } from "../src/lib/readme-page.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");
const DOCS = join(import.meta.dir, "..", "src", "content", "docs");

/** Where each kind of page goes, as a folder of the docs and as the site's address. */
const sets = [
  { packages: repoCatalog(), folder: "plugins" },
  { packages: repoLibraries(), folder: "your-plugins/libraries" },
];
const pages = new Map(sets.flatMap(({ packages, folder }) => packages.map((p) => [relative(ROOT, p.path), `${folder}/${p.slug}/`] as const)));

for (const { packages, folder } of sets) {
  const out = join(DOCS, folder);
  mkdirSync(out, { recursive: true });
  for (const file of readdirSync(out)) if (file.endsWith(".md")) rmSync(join(out, file));
  for (const pkg of packages) {
    const readme = join(pkg.path, "README.md");
    if (!existsSync(readme)) throw new Error(`catalog: ${pkg.package} has no README.md`);
    const page = readmePage(readFileSync(readme, "utf8"), {
      pkg,
      page: `${folder}/${pkg.slug}/`,
      repoPath: relative(ROOT, pkg.path),
      pageOf: (dir) => pages.get(dir),
    });
    writeFileSync(join(out, `${pkg.slug}.md`), page);
  }
  console.log(`[docs] ${packages.length} pages written in ${folder}`);
}
