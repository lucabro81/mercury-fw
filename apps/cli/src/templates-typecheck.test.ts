/**
 * What `mfw create` writes typechecks as written: every template's
 * `mercury.config.ts`, rendered from the repo's own package declarations,
 * against the sources of this repo's packages. A config the core's types
 * refuse (a profile without its `layers`) fails here, not in a new app.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readManifest, type PackageManifest } from "./manifests.ts";
import { renderApp } from "./render.ts";
import { TEMPLATES } from "./templates.ts";

/** Where the apps are written: inside the CLI's workspace, ignored by git, removed afterwards. */
const ROOT = join(import.meta.dir, "../.scaffold-check-templates");
const PACKAGES = join(import.meta.dir, "../../../packages");

/** Every package in the repo: its name, its folder, its manifest. */
function repoPackages(): Array<{ name: string; dir: string; manifest: PackageManifest }> {
  const found = [];
  for (const bucket of readdirSync(PACKAGES)) {
    for (const dir of readdirSync(join(PACKAGES, bucket))) {
      const file = join(PACKAGES, bucket, dir, "package.json");
      if (!existsSync(file)) continue;
      const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      if (raw.version === undefined) continue;
      found.push({ name: String(raw.name), dir: join(PACKAGES, bucket, dir), manifest: readManifest(raw) });
    }
  }
  return found;
}

beforeAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
  const packages = repoPackages();
  const manifests = new Map(packages.map((p) => [p.name, p.manifest]));
  const versions = { "@mercury-fw/cli": "0.0.0", "@mercury-fw/core": "0.0.0", "@mercury-fw/formatter": "0.0.0" };
  for (const template of TEMPLATES) {
    const files = renderApp({
      name: template.id,
      assistantName: "Mercury",
      role: template.role ?? "an internal assistant",
      packages: template.packages,
      template: template.id,
      manifests,
      versions,
    });
    for (const path of ["mercury.config.ts", "package.json", "locales/en.json"]) {
      const file = join(ROOT, template.id, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, files.get(path)!);
    }
  }
  // Each @mercury-fw/* import resolves to the package's source in this repo, as the workspace's own do.
  const paths = Object.fromEntries(packages.map((p) => [p.name, [join(p.dir, "index.ts")]]));
  writeFileSync(
    join(ROOT, "tsconfig.json"),
    JSON.stringify({ extends: "../tsconfig.json", compilerOptions: { paths, resolveJsonModule: true }, include: ["*/mercury.config.ts"], exclude: [] }),
  );
});

afterAll(() => {
  rmSync(ROOT, { recursive: true, force: true });
});

describe("every template's mercury.config.ts", () => {
  test(
    "typechecks against the repo's packages",
    async () => {
      const proc = Bun.spawn([join(import.meta.dir, "../node_modules/.bin/tsc"), "--noEmit", "-p", "tsconfig.json"], {
        cwd: ROOT,
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect({ code, output: stdout + stderr }).toEqual({ code: 0, output: "" });
    },
    180_000,
  );
});
