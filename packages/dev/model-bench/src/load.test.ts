import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findSuites, loadSuite, suiteDir } from "./load.ts";

let app: string;

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), "model-bench-load-"));
});
afterEach(() => rmSync(app, { recursive: true, force: true }));

/** Writes `content` at `path` in the app. */
function write(path: string, content: string): void {
  mkdirSync(dirname(join(app, path)), { recursive: true });
  writeFileSync(join(app, path), content);
}

const SUITE = `export default { compose: () => ({ plugins: [] }), tasks: [] };`;

/** A package of the app declaring `bench` as its `mercury.bench`, installed with `files`. */
function install(name: string, bench: unknown, files: Record<string, string> = { "index.ts": SUITE }): void {
  write(`node_modules/${name}/package.json`, JSON.stringify({ name, mercury: { bench } }));
  for (const [path, content] of Object.entries(files)) write(`node_modules/${name}/${path}`, content);
}

/** The app's package.json, with these dependencies. */
const manifest = (dependencies: string[], devDependencies: string[] = []) =>
  write("package.json", JSON.stringify({ dependencies: Object.fromEntries(dependencies.map((d) => [d, "^1"])), devDependencies: Object.fromEntries(devDependencies.map((d) => [d, "^1"])) }));

describe("findSuites", () => {
  test("the app's own, a folder of bench/ each, then the ones its packages declare", () => {
    manifest(["@mercury-fw/core"], ["@mercury-fw/bench-jira", "acme-measures"]);
    install("@mercury-fw/core", undefined);
    install("@mercury-fw/bench-jira", { suite: "jira", entry: "./index.ts" });
    install("acme-measures", { suite: "invoices", entry: "src/suite.ts" }, { "src/suite.ts": SUITE });
    write("bench/orders/index.ts", SUITE);
    write("bench/wifi/index.ts", SUITE);
    expect(findSuites(app).suites).toEqual([
      { name: "orders", entry: join(app, "bench/orders/index.ts"), from: "bench/orders" },
      { name: "wifi", entry: join(app, "bench/wifi/index.ts"), from: "bench/wifi" },
      { name: "jira", entry: join(app, "node_modules/@mercury-fw/bench-jira/index.ts"), from: "@mercury-fw/bench-jira" },
      { name: "invoices", entry: join(app, "node_modules/acme-measures/src/suite.ts"), from: "acme-measures" },
    ]);
  });

  test("a folder without an index.ts isn't a suite (the results), nor is a file", () => {
    write("bench/results/jira/x.json", "{}");
    write("bench/models.ts", "export default {};");
    expect(findSuites(app).suites).toEqual([]);
  });

  test("an app without bench/ or without a package.json has none", () => {
    expect(findSuites(app)).toEqual({ suites: [], notInstalled: [] });
    manifest([]);
    expect(findSuites(app)).toEqual({ suites: [], notInstalled: [] });
  });

  test("a dependency that isn't installed is named, not an error", () => {
    manifest([], ["@mercury-fw/bench-jira"]);
    expect(findSuites(app)).toEqual({ suites: [], notInstalled: ["@mercury-fw/bench-jira"] });
  });

  test("a suite of the app and one of a package with the same name are an error naming both", () => {
    manifest([], ["@mercury-fw/bench-jira"]);
    install("@mercury-fw/bench-jira", { suite: "jira", entry: "./index.ts" });
    write("bench/jira/index.ts", SUITE);
    expect(() => findSuites(app)).toThrow('two suites are named "jira": bench/jira and @mercury-fw/bench-jira');
  });

  test("a folder whose name can't be a suite's is an error: it would never be found", () => {
    write("bench/My Suite/index.ts", SUITE);
    expect(() => findSuites(app)).toThrow('bench/My Suite: "My Suite" isn\'t a suite name (lowercase letters, digits and hyphens)');
  });

  const malformed: Array<[string, unknown, string]> = [
    ["not an object", "jira", "expected an object with suite and entry"],
    ["no name", { entry: "./index.ts" }, "suite must be lowercase letters, digits and hyphens"],
    ["a name that isn't one", { suite: "My Suite", entry: "./index.ts" }, "suite must be lowercase letters, digits and hyphens"],
    ["no entry", { suite: "jira" }, "entry must be a path inside the package"],
    ["an entry outside the package", { suite: "jira", entry: "../x.ts" }, "entry must be a path inside the package"],
    ["an entry that isn't there", { suite: "jira", entry: "./suite.ts" }, "entry ./suite.ts doesn't exist"],
    ["a field it doesn't know", { suite: "jira", entry: "./index.ts", plugin: "x" }, 'unknown field "plugin"'],
  ];
  for (const [what, bench, message] of malformed) {
    test(`a malformed declaration is an error naming the package: ${what}`, () => {
      manifest([], ["acme"]);
      install("acme", bench);
      expect(() => findSuites(app)).toThrow(`acme: invalid mercury.bench: ${message}`);
    });
  }
});

describe("loadSuite", () => {
  test("loads the default export, from the app or from a package", async () => {
    manifest([], ["acme"]);
    install("acme", { suite: "invoices", entry: "./index.ts" }, { "index.ts": `export default { compose: () => ({ plugins: [] }), fixtures: () => [], tasks: [{ id: "a" }] };` });
    write("bench/orders/index.ts", SUITE);
    expect((await loadSuite("orders", app)).tasks).toEqual([]);
    const invoices = await loadSuite("invoices", app);
    expect(typeof invoices.compose).toBe("function");
    expect(typeof invoices.fixtures).toBe("function");
    expect(invoices.tasks).toHaveLength(1);
  });

  test("an unknown suite is an error listing the ones there are", async () => {
    write("bench/orders/index.ts", SUITE);
    write("bench/wifi/index.ts", SUITE);
    await expect(loadSuite("jira", app)).rejects.toThrow('no suite "jira" (there are: orders, wifi)');
  });

  test("with none at all, says where they go; a dependency not installed is named", async () => {
    await expect(loadSuite("jira", app)).rejects.toThrow('no suite "jira": the app has none, in bench/<suite>/index.ts or in a package such as @mercury-fw/bench-jira');
    manifest([], ["@mercury-fw/bench-jira"]);
    await expect(loadSuite("jira", app)).rejects.toThrow("not installed yet: @mercury-fw/bench-jira (run bun install)");
  });

  test("a default export of the wrong shape is an error saying what's missing", async () => {
    write("bench/bad/index.ts", `export default { plugin: () => ({}), fixtures: [], tasks: [] };`);
    await expect(loadSuite("bad", app)).rejects.toThrow("the bad suite (bench/bad) doesn't export a suite by default: it needs compose and tasks");
  });

  test("a module without a default export is the same error", async () => {
    write("bench/none/index.ts", `export const x = 1;`);
    await expect(loadSuite("none", app)).rejects.toThrow("doesn't export a suite by default");
  });
});

describe("suiteDir", () => {
  test("is the app's folder of the suite, or the whole package", () => {
    manifest([], ["acme"]);
    install("acme", { suite: "invoices", entry: "src/suite.ts" }, { "src/suite.ts": SUITE });
    write("bench/orders/index.ts", SUITE);
    expect(suiteDir("orders", app)).toBe(join(app, "bench/orders"));
    expect(suiteDir("invoices", app)).toBe(join(app, "node_modules/acme"));
  });
});
