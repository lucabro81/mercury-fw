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
  /** The app's commit, whose lockfile says which packages ran; empty for an app without one. */
  commit: string;
  /** Whether the commit is the code that ran: no change to the tracked files, and no file git doesn't
   * track among the app's own plugins. Other untracked files don't count (a run's results, a candidate
   * skill): the skills and the suite have hashes of their own. */
  clean: boolean;
  /** The suite's name. */
  suite: string;
  /** The model's key in models.ts: a name only, what it points to is what counts. */
  modelKey: string;
  /** The model's name on its server. */
  model: string;
  /** The model's provider (`ollama`). Missing in a run recorded before providers, all of them on an Ollama. */
  provider?: string;
  /** Where the model ran, as its provider names it. */
  endpoint?: string;
  /** Where the model ran, in a run recorded before providers: its Ollama's address, read as its endpoint. */
  host?: string;
  /** The model's settings (think, temperature, top_p, top_k), only those set. Missing in a run recorded before they were. */
  settings?: MercuryModel;
  /** The model's quantization, as its provider reports it; empty when it doesn't. */
  quantization: string;
  /** Where the model's weights come from, as its provider reports it (the name it's served with can be any). Missing when it doesn't, and in a run recorded before it was. */
  weights?: string;
  /** What the model can do (tools, thinking…), as its provider reports it; empty when it doesn't. */
  capabilities: string[];
  /** Each skill of the suite, by name: `off`, or the sha256 of the body that ran. */
  skills: Record<string, string>;
  /** sha256 of the suite (its folder or package; tests, and what's installed or built in it, left out). */
  data: string;
};

/** Each skill of the suite as it ran, by name: out, or with this body. */
export type SkillsRan = Record<string, "off" | { body: string }>;

export type ConditionsDeps = {
  /** Runs git with `args` in the app's folder and returns its stdout; throws when git can't. */
  git: (args: string[]) => Promise<string>;
  /** The model the run uses. */
  model: RunModel;
  /** The suite's name. */
  suite: string;
};

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** What's installed or built in a package, not written for it. */
const NOT_DATA = new Set(["node_modules", "dist"]);

/** Every file under `dir`, recursively, as paths relative to it, sorted; what's installed or built left out. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .filter((path) => !path.split("/").some((part) => NOT_DATA.has(part)))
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

/** The app's commit and whether it's the code that runs; none, and not, when the app has no git or no commit yet. */
async function codeOf(git: ConditionsDeps["git"]): Promise<{ commit: string; clean: boolean }> {
  try {
    const [commit, changed, untracked] = await Promise.all([
      git(["rev-parse", "HEAD"]),
      git(["status", "--porcelain", "--untracked-files=no"]),
      git(["ls-files", "--others", "--exclude-standard", "--", "plugins"]),
    ]);
    return { commit: commit.trim(), clean: changed.trim() === "" && untracked.trim() === "" };
  } catch {
    return { commit: "", clean: false };
  }
}

/** The conditions of a run with `skills` on the suite in `dataDir`. */
export async function collectConditions(skills: SkillsRan, dataDir: string, deps: ConditionsDeps): Promise<RunConditions> {
  const [code, data] = await Promise.all([codeOf(deps.git), dataHash(dataDir)]);
  return {
    ...code,
    suite: deps.suite,
    modelKey: deps.model.key,
    model: deps.model.model,
    provider: deps.model.provider,
    endpoint: deps.model.endpoint,
    settings: deps.model.settings,
    quantization: deps.model.quantization,
    ...(deps.model.weights === undefined ? {} : { weights: deps.model.weights }),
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

/** The provider a run's model ran on: an Ollama for a run recorded before providers. */
const providerOf = (c: RunConditions) => c.provider ?? "ollama";

/** Where a run's model ran: its endpoint, or its Ollama's address in a run recorded before providers. */
const endpointOf = (c: RunConditions) => c.endpoint ?? c.host ?? "";

/** The conditions in which `a` and `b` differ, the skills and the model's key aside; a tree with changes, or settings a run didn't record, always count as one. */
export function conditionsDiffer(a: RunConditions, b: RunConditions): Array<keyof RunConditions> {
  const differ: Array<keyof RunConditions> = [];
  if (a.commit !== b.commit) differ.push("commit");
  if (!a.clean || !b.clean) differ.push("clean");
  if (a.suite !== b.suite) differ.push("suite");
  if (a.model !== b.model) differ.push("model");
  if (providerOf(a) !== providerOf(b)) differ.push("provider");
  if (endpointOf(a) !== endpointOf(b)) differ.push("endpoint");
  if (!sameSettings(a.settings, b.settings)) differ.push("settings");
  if (a.quantization !== b.quantization) differ.push("quantization");
  if (a.weights !== b.weights) differ.push("weights");
  if (a.data !== b.data) differ.push("data");
  return differ;
}

/** What's known of the weights that ran: the quantization, and where they come from. */
export const weightsSaid = (c: RunConditions): string[] => [
  ...(c.quantization === "" ? [] : [c.quantization]),
  ...(c.weights === undefined ? [] : [`weights ${c.weights}`]),
];
