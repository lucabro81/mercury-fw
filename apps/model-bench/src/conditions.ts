/**
 * What a run was made under: the code (commit, and whether the tree had
 * changes), the model, each skill's state and the suite. Two runs compare only
 * when everything but the skills matches, since a difference anywhere else
 * could be what moved the score.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { MercuryModel } from "@mercury-fw/core";
import type { RunModel } from "./models.ts";

export type RunConditions = {
  /** The repo's commit. */
  commit: string;
  /** Whether the tracked files had no changes: only then is the commit the code that ran. Files git
   * doesn't track don't count (a run's own --json file, a candidate skill): the skill and the training
   * data have hashes of their own. */
  clean: boolean;
  /** The suite's name. */
  suite: string;
  /** The model's key in models.yaml: a name only, what it points to is what counts. */
  modelKey: string;
  /** The model's name on its Ollama. */
  model: string;
  /** The model's Ollama endpoint. */
  host: string;
  /** The model's settings (think, temperature, top_p, top_k), only those set. Missing in a run recorded before they were. */
  settings?: MercuryModel;
  /** The model's quantization, as its Ollama reports it. */
  quantization: string;
  /** What the model can do (tools, thinking…), as its Ollama reports it. */
  capabilities: string[];
  /** Each skill of the suite, by name: `off`, or the sha256 of the body that ran. */
  skills: Record<string, string>;
  /** sha256 of the suite (its folder, tests left out). */
  data: string;
};

/** Each skill of the suite as it ran, by name: out, or with this body. */
export type SkillsRan = Record<string, "off" | { body: string }>;

export type ConditionsDeps = {
  /** Runs git with `args` in the repo and returns its stdout. */
  git: (args: string[]) => Promise<string>;
  /** The model the run uses. */
  model: RunModel;
  /** The suite's name. */
  suite: string;
};

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Every file under `dir`, recursively, as paths relative to it, sorted. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
}

/** sha256 over the paths and contents of the files under `dir`, tests left out: they don't change a run. */
async function dataHash(dir: string): Promise<string> {
  const hash = createHash("sha256");
  for (const path of (await filesUnder(dir)).filter((p) => !p.endsWith(".test.ts"))) {
    hash.update(`${path}\0`);
    hash.update(await readFile(join(dir, path)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** The conditions of a run with `skills` on the suite in `dataDir`. */
export async function collectConditions(skills: SkillsRan, dataDir: string, deps: ConditionsDeps): Promise<RunConditions> {
  const [commit, status, data] = await Promise.all([deps.git(["rev-parse", "HEAD"]), deps.git(["status", "--porcelain", "--untracked-files=no"]), dataHash(dataDir)]);
  return {
    commit: commit.trim(),
    clean: status.trim() === "",
    suite: deps.suite,
    modelKey: deps.model.key,
    model: deps.model.model,
    host: deps.model.host,
    settings: deps.model.settings,
    quantization: deps.model.quantization,
    capabilities: deps.model.capabilities,
    skills: Object.fromEntries(Object.entries(skills).map(([name, ran]) => [name, ran === "off" ? "off" : sha256(ran.body)])),
    data,
  };
}

/** Whether two runs' settings are known and the same, whatever order their entries were written in. */
function sameSettings(a: MercuryModel | undefined, b: MercuryModel | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  const keys: Array<keyof MercuryModel> = ["think", "temperature", "topP", "topK"];
  return keys.every((key) => a[key] === b[key]);
}

/** The conditions in which `a` and `b` differ, the skills and the model's key aside; a tree with changes, or settings a run didn't record, always count as one. */
export function conditionsDiffer(a: RunConditions, b: RunConditions): Array<keyof RunConditions> {
  const differ: Array<keyof RunConditions> = [];
  if (a.commit !== b.commit) differ.push("commit");
  if (!a.clean || !b.clean) differ.push("clean");
  if (a.suite !== b.suite) differ.push("suite");
  if (a.model !== b.model) differ.push("model");
  if (a.host !== b.host) differ.push("host");
  if (!sameSettings(a.settings, b.settings)) differ.push("settings");
  if (a.quantization !== b.quantization) differ.push("quantization");
  if (a.data !== b.data) differ.push("data");
  return differ;
}
