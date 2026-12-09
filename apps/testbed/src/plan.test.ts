/**
 * What `bun run create` does for a given command line: the steps, in order,
 * from packing the workspaces to the app installing them. Running them is
 * `create.ts`; this is only the plan, so the decisions are tested without
 * spawning anything.
 */
import { describe, expect, test } from "bun:test";
import { packagesOfTest, parseCreateArgs, planCreate } from "./plan.ts";

const ROOT = "/repo/apps/testbed";

describe("parseCreateArgs", () => {
  test("name, template, packages, fresh", () => {
    expect(parseCreateArgs(["prova", "--template", "complete", "--packages", "plugin-jira, plugin-bitbucket", "--fresh"])).toEqual({
      name: "prova",
      template: "complete",
      packages: ["plugin-jira", "plugin-bitbucket"],
      fresh: true,
    });
  });

  test("--from: a test file whose plugins and channels the app gets", () => {
    expect(parseCreateArgs(["prova", "--from", "tests/jira.e2e.ts"])).toEqual({ name: "prova", from: "tests/jira.e2e.ts", fresh: false });
  });

  test("a name that isn't a folder name, or none at all, is an error", () => {
    expect(() => parseCreateArgs([])).toThrow("usage: bun run create <name>");
    expect(() => parseCreateArgs(["../escape"])).toThrow('"../escape" isn\'t a folder name');
  });

  test("an unknown flag or a second name is an error", () => {
    expect(() => parseCreateArgs(["prova", "--plugins", "jira"])).toThrow("--plugins");
    expect(() => parseCreateArgs(["prova", "other"])).toThrow("usage: bun run create <name>");
  });

  test("--from with --packages is an error: the test says what the app has", () => {
    expect(() => parseCreateArgs(["prova", "--from", "t.e2e.ts", "--packages", "plugin-jira"])).toThrow("--from takes the packages from the test");
  });
});

describe("packagesOfTest", () => {
  // A test names plugins and channels as they load; the catalog by package.
  test("a test's plugins and channels as catalog packages, the HTTP channel left to the template", () => {
    expect(packagesOfTest({ plugins: ["jira", "web-search"], channels: ["google-chat"], cases: [{ channel: "http" }] })).toEqual([
      "plugin-jira",
      "plugin-web-search",
      "channel-google-chat",
    ]);
    expect(packagesOfTest({})).toEqual([]);
  });
});

describe("planCreate", () => {
  // #37: the app is created on the tarballs, so a package the registry
  // doesn't have yet (a new auth provider) doesn't stop it.
  test("a new app: pack, then create it with the CLI of this repo on the tarballs, which installs them", () => {
    expect(planCreate({ name: "prova", packages: ["plugin-jira"], fresh: false }, { root: ROOT, exists: false })).toEqual([
      { step: "pack" },
      {
        step: "run",
        argv: ["mfw", "create", "apps/prova", "--template", "minimal", "--packages", "plugin-jira", "--local-packages", ".packs", "--yes"],
        cwd: ROOT,
      },
    ]);
  });

  // The minimal template has the HTTP channel with the static auth provider, whose test tokens make two users.
  test("minimal unless another template is given; no packages added unless given", () => {
    const create = (args: { template?: string; packages?: string[] }) =>
      (planCreate({ name: "prova", fresh: false, ...args }, { root: ROOT, exists: false })[1] as { argv: string[] }).argv;
    expect(create({})).toEqual(["mfw", "create", "apps/prova", "--template", "minimal", "--local-packages", ".packs", "--yes"]);
    expect(create({ template: "complete" }).slice(3, 5)).toEqual(["--template", "complete"]);
  });

  test("an app that exists: only pack and install again, keeping its config and .env", () => {
    expect(planCreate({ name: "prova", fresh: false }, { root: ROOT, exists: true })).toEqual([
      { step: "pack" },
      { step: "run", argv: ["mfw", "local-packages", "../../.packs"], cwd: `${ROOT}/apps/prova` },
    ]);
  });

  // #140 review: on an existing app the flags were dropped without a word.
  test("a template, packages or a test given for an app that exists: a warning first, its config stays", () => {
    for (const given of [{ packages: ["plugin-bitbucket"] }, { template: "complete" }, { from: "tests/x.e2e.ts", packages: [] }]) {
      const plan = planCreate({ name: "prova", fresh: false, ...given }, { root: ROOT, exists: true });
      expect(plan[0]).toEqual({
        step: "warn",
        message: `${ROOT}/apps/prova exists: its packages stay as they are (--fresh makes it anew with the ones given)`,
      });
      expect(plan.slice(1).map((s) => s.step)).toEqual(["pack", "run"]);
    }
    expect(planCreate({ name: "prova", fresh: false }, { root: ROOT, exists: true })[0]).toEqual({ step: "pack" });
  });

  test("--fresh on an app that doesn't exist: nothing to remove", () => {
    expect(planCreate({ name: "prova", packages: ["plugin-jira"], fresh: true }, { root: ROOT, exists: false }).map((s) => s.step)).toEqual(["pack", "run"]);
  });

  test("--fresh on an app that exists: removed first, then made anew", () => {
    const plan = planCreate({ name: "prova", packages: ["plugin-jira"], fresh: true }, { root: ROOT, exists: true });
    expect(plan.map((s) => (s.step === "run" ? s.argv.slice(0, 2).join(" ") : s.step))).toEqual(["remove", "pack", "mfw create"]);
    expect(plan[0]).toEqual({ step: "remove", dir: `${ROOT}/apps/prova` });
  });
});
