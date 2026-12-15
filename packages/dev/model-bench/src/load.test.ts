import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSuite, suitePath } from "./load.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-bench-load-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Writes the suite `name`'s index.ts under `dir` with `source` as its body. */
function writeSuite(name: string, source: string): void {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "index.ts"), source);
}

describe("suitePath", () => {
  test("is the suite's index.ts in the suites folder", () => {
    expect(suitePath("jira", "/bench/suites")).toBe("/bench/suites/jira/index.ts");
  });

  test("is in this app's suites folder by default", () => {
    expect(suitePath("jira")).toBe(join(import.meta.dir, "..", "suites", "jira", "index.ts"));
  });

  test("refuses a name that isn't a folder's", () => {
    expect(() => suitePath("../core", "/bench/suites")).toThrow('"../core" isn\'t a suite name');
    expect(() => suitePath("", "/bench/suites")).toThrow('"" isn\'t a suite name');
  });
});

describe("loadSuite", () => {
  test("loads the default export", async () => {
    writeSuite("demo", `export default { compose: () => ({ plugins: [] }), fixtures: [], tasks: [{ id: "a" }] };`);
    const suite = await loadSuite("demo", dir);
    expect(typeof suite.compose).toBe("function");
    expect(suite.tasks).toHaveLength(1);
  });

  test("loads a suite whose fixtures are made by a function", async () => {
    writeSuite("fresh", `export default { compose: () => ({ plugins: [] }), fixtures: () => [], tasks: [] };`);
    expect(typeof (await loadSuite("fresh", dir)).fixtures).toBe("function");
  });

  test("loads a suite without fixtures: its plugins run no CLI", async () => {
    writeSuite("api", `export default { compose: () => ({ plugins: [] }), tasks: [] };`);
    expect((await loadSuite("api", dir)).fixtures).toBeUndefined();
  });

  test("a missing suite says where it looked", async () => {
    await expect(loadSuite("nothing", dir)).rejects.toThrow(`no suite "nothing": no ${join(dir, "nothing", "index.ts")}`);
  });

  test("a default export of the wrong shape is an error saying what's missing", async () => {
    writeSuite("bad", `export default { plugin: () => ({}), fixtures: [], tasks: [] };`);
    await expect(loadSuite("bad", dir)).rejects.toThrow("the bad suite's index.ts doesn't export a suite: it needs compose and tasks");
  });

  test("a module without a default export is the same error", async () => {
    writeSuite("none", `export const x = 1;`);
    await expect(loadSuite("none", dir)).rejects.toThrow("doesn't export a suite");
  });
});
