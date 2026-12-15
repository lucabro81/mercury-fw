/**
 * The app the bench works on, and what it keeps there: everything is in the
 * app's `bench/` folder, its own suites (`bench/<suite>/index.ts`, found by
 * `load.ts`), the models (`bench/models.yaml`, each person's own) and the
 * results (`bench/results/`, kept out of git).
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

/** The app's folder: the one `mfw` hands a package's command, else the current one. */
export const appDir = (env: Record<string, string | undefined> = process.env, cwd: string = process.cwd()): string => env.MFW_APP_DIR || cwd;

/** The models file of the app in `app`. */
export const modelsPath = (app: string): string => join(app, "bench", "models.yaml");

/** Where the app's runs go when `--out` doesn't say. */
export const resultsDir = (app: string): string => join(app, "bench", "results");

/** Whether `path` is `folder` or in it. */
function isIn(path: string, folder: string): boolean {
  const from = relative(folder, path);
  return from !== ".." && !from.startsWith("../") && !isAbsolute(from);
}

/** Makes a run's folder `out`. One under the results folder `results` keeps
 * them all out of git, with a `.gitignore` of their own the first time: they
 * depend on the model and the machine. */
export async function makeOutDir(out: string, results: string): Promise<void> {
  await mkdir(out, { recursive: true });
  const ignore = join(results, ".gitignore");
  if (isIn(out, results) && !existsSync(ignore)) await writeFile(ignore, "*\n");
}
