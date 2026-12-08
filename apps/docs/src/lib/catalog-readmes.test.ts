/**
 * Every catalog package's README is its page on the site, so each one has
 * what a page needs: a title, a table of contents matching its sections, how
 * to add the package, what it needs in production, and its commands when it
 * brings any. A library's README is its page under Your plugins: the same,
 * but nothing on production, since a library runs inside a plugin.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoCatalog, repoLibraries } from "./catalog-data.ts";

/** GitHub's anchor for a heading's text. */
const anchor = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/** The README's lines outside fenced code blocks. */
function prose(readme: string): string[] {
  let fenced = false;
  return readme.split("\n").filter((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return false;
    }
    return !fenced;
  });
}

describe("the catalog's READMEs", () => {
  for (const pkg of repoCatalog()) {
    describe(pkg.package, () => {
      const lines = prose(readFileSync(join(pkg.path, "README.md"), "utf8"));
      const sections = lines.filter((l) => l.startsWith("## ")).map((l) => l.slice(3).trim());

      test("starts with a # title that names what it is, not the package", () => {
        expect(lines[0]).toMatch(/^# /);
        expect(lines[0]).not.toContain("@mercury-fw/");
      });

      test("its Contents lists every other ## section, in order", () => {
        expect(sections[0]).toBe("Contents");
        const start = lines.indexOf("## Contents");
        const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
        const listed = lines.slice(start + 1, end).filter((l) => l.startsWith("- ["));
        expect(listed).toEqual(sections.slice(1).map((s) => `- [${s}](#${anchor(s)})`));
      });

      test("says how to add it and what it needs in production", () => {
        expect(sections).toContain("Adding it");
        expect(sections).toContain("In production");
      });

      test(pkg.commands.length > 0 ? "explains its commands" : "has no Commands section, since it brings none", () => {
        expect(sections.includes("Commands")).toBe(pkg.commands.length > 0);
      });
    });
  }
});

describe("the libraries' READMEs", () => {
  for (const pkg of repoLibraries()) {
    describe(pkg.package, () => {
      const lines = prose(readFileSync(join(pkg.path, "README.md"), "utf8"));
      const sections = lines.filter((l) => l.startsWith("## ")).map((l) => l.slice(3).trim());

      test("starts with a # title that names what it is, not the package", () => {
        expect(lines[0]).toMatch(/^# /);
        expect(lines[0]).not.toContain("@mercury-fw/");
      });

      test("its Contents lists every other ## section, in order, Adding it among them", () => {
        expect(sections[0]).toBe("Contents");
        const start = lines.indexOf("## Contents");
        const end = lines.findIndex((l, i) => i > start && l.startsWith("## "));
        expect(lines.slice(start + 1, end).filter((l) => l.startsWith("- ["))).toEqual(sections.slice(1).map((s) => `- [${s}](#${anchor(s)})`));
        expect(sections).toContain("Adding it");
      });
    });
  }
});
