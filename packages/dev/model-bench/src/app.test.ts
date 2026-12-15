import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appDir, makeOutDir, modelsPath, resultsDir } from "./app.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-bench-app-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the app's folder", () => {
  test("is the one mfw hands over, else the current one", () => {
    expect(appDir({ MFW_APP_DIR: "/apps/shop" }, "/apps/shop/plugins/x")).toBe("/apps/shop");
    expect(appDir({}, "/apps/shop")).toBe("/apps/shop");
    expect(appDir({ MFW_APP_DIR: "" }, "/apps/shop")).toBe("/apps/shop");
  });

  test("holds the models and the results in bench/", () => {
    expect(modelsPath("/apps/shop")).toBe("/apps/shop/bench/models.yaml");
    expect(resultsDir("/apps/shop")).toBe("/apps/shop/bench/results");
  });
});

describe("makeOutDir", () => {
  test("a run's folder under the results is made, the results kept out of git", async () => {
    const results = join(dir, "bench/results");
    await makeOutDir(join(results, "jira-1"), results);
    expect(existsSync(join(results, "jira-1"))).toBe(true);
    expect(readFileSync(join(results, ".gitignore"), "utf8")).toBe("*\n");
  });

  test("a .gitignore already there stays as it is", async () => {
    const results = join(dir, "bench/results");
    await makeOutDir(join(results, "jira-1"), results);
    writeFileSync(join(results, ".gitignore"), "*.json\n");
    await makeOutDir(join(results, "jira-2"), results);
    expect(readFileSync(join(results, ".gitignore"), "utf8")).toBe("*.json\n");
  });

  test("a folder elsewhere is only made", async () => {
    const results = join(dir, "bench/results");
    await makeOutDir(join(dir, "bench/results-mine"), results);
    expect(existsSync(join(dir, "bench/results-mine"))).toBe(true);
    expect(existsSync(results)).toBe(false);
    expect(existsSync(join(dir, "bench/results-mine/.gitignore"))).toBe(false);
  });
});
