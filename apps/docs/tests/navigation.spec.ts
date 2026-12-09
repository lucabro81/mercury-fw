/**
 * The way around the built site: the section the header marks as current, and
 * on a phone-sized screen the menu every page offers (Starlight's on pages with
 * a sidebar, the header's own on the others) and the home's plain title.
 */
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const PHONE = { width: 375, height: 812 };
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("the header marks only the section a page belongs to", async ({ page }) => {
  // Guards against a match anywhere in the path: /concepts/plugins/ was marked
  // as both Docs and Plugins.
  await page.goto("concepts/plugins/");
  await expect(page.locator(".mfw-sections a[aria-current=page]")).toHaveText(["Docs"]);
  await page.goto("plugins/plugin-jira/");
  await expect(page.locator(".mfw-sections a[aria-current=page]")).toHaveText(["Packages"]);
  await page.goto("your-plugins/writing-plugins/");
  await expect(page.locator(".mfw-sections a[aria-current=page]")).toHaveText(["Docs"]);
  await page.goto("in-production/server/");
  await expect(page.locator(".mfw-sections a[aria-current=page]")).toHaveText(["Docs"]);
  await page.goto("");
  await expect(page.locator(".mfw-sections a[aria-current=page]")).toHaveCount(0);
});

test("a page that moved or was renamed is still found at its old address", async ({ page }) => {
  for (const [from, to] of [
    ["getting-started/starters/", "getting-started/templates/"],
    ["getting-started/local-plugin/", "your-plugins/local-plugin/"],
    ["getting-started/public-plugin/", "your-plugins/public-plugin/"],
    ["concepts/writing-plugins/", "your-plugins/writing-plugins/"],
    ["concepts/primitives/", "your-plugins/primitives/"],
  ]) {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`/${to}$`));
  }
});

// Your plugins lists its pages by hand (its Libraries group comes from the
// packages): guards against a page added to the folder and left out of it.
test("every page of Your plugins is in the sidebar", async ({ page }) => {
  const dist = join(import.meta.dirname, "..", "dist", "your-plugins");
  const built = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith("index.html"))
    .map((f) => `/mercury-fw/your-plugins/${f.replace(/index\.html$/, "")}`);
  await page.goto("your-plugins/local-plugin/");
  const linked = await page.locator("#starlight__sidebar a").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  expect(built.filter((path) => !linked.includes(path))).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("the home shows its title as text instead of the character field", async ({ page }) => {
    await page.goto("");
    await expect(page.locator(".mfw-field")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mercury Framework");
  });

  test("the home's menu opens with the sections, the theme and GitHub, and closes with Escape", async ({ page }) => {
    await page.goto("");
    const menu = page.locator("#mfw-menu");
    await expect(menu).toBeHidden();
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("navigation", { name: "Sections" }).getByRole("link")).toHaveText([
      "Docs",
      "Getting started",
      "Packages",
      "Changelog",
    ]);
    await expect(menu.getByRole("link", { name: "GitHub" })).toBeVisible();
    await expect(menu.getByRole("combobox", { name: "Select theme" })).toBeVisible();
    const results = await new AxeBuilder({ page }).include("#mfw-menu").withTags(WCAG).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  test("a docs page's menu starts with the sections and ends with GitHub and the theme", async ({ page }) => {
    await page.goto("concepts/plugins/");
    await page.getByRole("button", { name: "Menu" }).click();
    const pane = page.locator("#starlight__sidebar");
    await expect(pane.getByRole("navigation", { name: "Sections" }).getByRole("link")).toHaveText([
      "Docs",
      "Getting started",
      "Packages",
      "Changelog",
    ]);
    await expect(pane.locator(".mfw-menu-sections a[aria-current=page]")).toHaveText(["Docs"]);
    await expect(pane.getByRole("link", { name: "GitHub" })).toBeAttached();
    await expect(pane.getByRole("combobox", { name: "Select theme" })).toBeAttached();
  });
});

test("on a wide screen neither menu shows and the sections are in the header", async ({ page }) => {
  await page.goto("");
  await expect(page.getByRole("button", { name: "Menu" })).toBeHidden();
  await expect(page.locator(".mfw-sections")).toBeVisible();
  await page.goto("concepts/plugins/");
  await expect(page.locator(".mfw-menu-sections")).toBeHidden();
});
