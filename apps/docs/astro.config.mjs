// The documentation site: Starlight on Astro, our theme in one CSS file
// (src/styles/theme.css), the header and footer replaced, the contracts'
// reference generated from the types.
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import starlightTypeDoc, { typeDocSidebarGroup } from "starlight-typedoc";
import starlightLlmsTxt from "starlight-llms-txt";
import { catalogGroups } from "./src/lib/catalog.ts";
import { repoCatalog, repoLibraries } from "./src/lib/catalog-data.ts";

/** The catalog in the sidebar: its index, then a collapsed group per folder of packages. */
const catalogSidebar = [
  { label: "All packages", slug: "plugins" },
  ...catalogGroups(repoCatalog()).map((group) => ({
    label: group.label,
    collapsed: true,
    items: group.packages.map((pkg) => `plugins/${pkg.slug}`),
  })),
];

export default defineConfig({
  site: "https://lucabro81.github.io",
  base: "/mercury-fw",
  trailingSlash: "always",
  // Pages that moved to Your plugins, still found at their old address.
  redirects: {
    "/getting-started/local-plugin/": "/mercury-fw/your-plugins/local-plugin/",
    "/getting-started/public-plugin/": "/mercury-fw/your-plugins/public-plugin/",
    "/concepts/writing-plugins/": "/mercury-fw/your-plugins/writing-plugins/",
    "/concepts/primitives/": "/mercury-fw/your-plugins/primitives/",
    "/getting-started/starters/": "/mercury-fw/getting-started/templates/",
  },
  integrations: [
    starlight({
      title: "Mercury Framework",
      description: "A framework for building your own agent: you declare what it's made of, Mercury runs the rest.",
      favicon: "/favicon.svg",
      customCss: [
        "@fontsource/ibm-plex-serif/latin-400.css",
        "@fontsource/ibm-plex-serif/latin-400-italic.css",
        "@fontsource/ibm-plex-serif/latin-700.css",
        "@fontsource/ibm-plex-mono/latin-400.css",
        "@fontsource/ibm-plex-mono/latin-700.css",
        "./src/styles/theme.css",
      ],
      components: {
        Header: "./src/components/Header.astro",
        Footer: "./src/components/Footer.astro",
        PageTitle: "./src/components/PageTitle.astro",
        Sidebar: "./src/components/Sidebar.astro",
        MobileMenuFooter: "./src/components/MobileMenuFooter.astro",
      },
      expressiveCode: {
        themes: ["github-dark-default", "github-light-default"],
        styleOverrides: { borderRadius: "4px", frames: { shadowColor: "transparent" } },
        // Wrapped lines: a block that scrolls sideways is a region keyboard users can't reach.
        defaultProps: { wrap: true, preserveIndent: true },
      },
      pagefind: true,
      plugins: [
        starlightTypeDoc({
          entryPoints: [
            "../../packages/libs/core/index.ts",
            "../../packages/types/plugin-types/index.ts",
            "../../packages/types/channel-types/index.ts",
            "../../packages/libs/cli-engine/index.ts",
            "../../packages/libs/utils/index.ts",
          ],
          tsconfig: "./typedoc.tsconfig.json",
          output: "reference/api",
          sidebar: { label: "Contracts and libraries (generated)", collapsed: true },
          typeDoc: { excludePrivate: true, excludeInternal: true, entryFileName: "index" },
        }),
        starlightLlmsTxt(),
      ],
      sidebar: [
        { label: "Concepts", items: [{ autogenerate: { directory: "concepts" } }] },
        { label: "Getting started", items: [{ autogenerate: { directory: "getting-started" } }] },
        { label: "Composing the app", items: catalogSidebar },
        {
          label: "Your plugins",
          // Listed by hand to put the Libraries group last; a test checks every page of the folder is here.
          items: [
            "your-plugins/local-plugin",
            "your-plugins/writing-plugins",
            "your-plugins/primitives",
            "your-plugins/public-plugin",
            { label: "Libraries", collapsed: true, items: repoLibraries().map((lib) => `your-plugins/libraries/${lib.slug}`) },
          ],
        },
        { label: "In production", items: [{ autogenerate: { directory: "in-production" } }] },
        { label: "Cookbook", items: [{ autogenerate: { directory: "cookbook" } }] },
        {
          label: "Reference",
          items: [
            "reference/config",
            "reference/cli",
            "reference/environment",
            { label: "HTTP API", link: "/reference/http-api/", attrs: { "data-external-page": "" } },
            typeDocSidebarGroup,
          ],
        },
        { label: "Changelog", link: "/changelog/" },
      ],
    }),
  ],
});
