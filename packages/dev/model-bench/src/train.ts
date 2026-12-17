/**
 * `mfw bench train`: SkillOpt trains a plugin's skill on its training
 * tasks. Everything SkillOpt needs goes into a fresh output folder (the tasks
 * as its split items, the skill's body without its frontmatter, which SkillOpt
 * knows nothing of, and its config); SkillOpt runs on it through the adapter,
 * each rollout a `mfw bench run`; its best skill comes back as a whole
 * `SKILL.md`, SkillOpt's own blocks taken out and the plugin's name and
 * description put back. Nothing is written into the plugin: adopting a
 * trained skill is a change made by hand, after `compare` on the test split.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Skill } from "@mercury-fw/plugin-types";
import { makeOutDir, modelsPath, resultsDir } from "./app.ts";
import type { Suite } from "./contract.ts";
import { loadSuite } from "./load.ts";
import { stamp } from "./matrix.ts";
import { loadModels, pickModels, type ModelEntry } from "./models.ts";
import { composeSuite, pluginsOf, selectTasks } from "./harness.ts";
import { soleSkill } from "./skill-override.ts";
import { ADAPTER_ENV, readPin, skilloptArgv } from "./skillopt.ts";
import { skillOptItems } from "./skillopt-out.ts";

/** What `train` was asked for. */
export type TrainOptions = {
  suite: string;
  /** The models.ts key of the model the skill runs on. */
  model: string;
  /** The skill to train; the suite's only one when absent. */
  skill?: string;
  config?: string;
  out?: string;
};

export type TrainDeps = {
  loadSuite: (name: string) => Promise<Suite>;
  /** The models of models.ts, by key. */
  loadModels: () => Promise<Record<string, ModelEntry>>;
  /** Runs `argv` (uv running SkillOpt) with `secrets` added to its environment, and returns its exit code. */
  runSkillOpt: (argv: string[], secrets: Record<string, string>) => Promise<number>;
  print: (line: string) => void;
  now?: () => Date;
  /** Where an output folder goes when none is given. */
  resultsDir: string;
};

/** The settings `train` starts from. */
const DEFAULTS_PATH = join(import.meta.dir, "..", "skillopt-defaults.yaml");

type Config = Record<string, unknown> & { env?: unknown; model?: Record<string, unknown> };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `over` merged into `base`, section by section: a value in `over` wins. */
function merge(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) out[key] = isObject(value) && isObject(out[key]) ? merge(out[key] as Record<string, unknown>, value) : value;
  return out;
}

/** `text` without SkillOpt's slow-update and appendix blocks, trimmed. */
export function stripSkillOptMarkers(text: string): string {
  return text
    .replace(/\n*<!-- SLOW_UPDATE_START -->[\s\S]*?<!-- SLOW_UPDATE_END -->\n*/g, "\n\n")
    .replace(/\n*<!-- APPENDIX_START -->[\s\S]*?<!-- APPENDIX_END -->\n*/g, "\n\n")
    .trim();
}

/** A whole `SKILL.md`: `skill`'s name and description over `body`. */
export function skillFile(skill: Pick<Skill, "name" | "description">, body: string): string {
  return `---\nname: ${skill.name}\ndescription: ${skill.description}\n---\n\n${body}\n`;
}

/**
 * SkillOpt's config: the defaults, then the model the skill runs on (`model`,
 * the --model entry's name and, when its provider gives one, its OpenAI-style
 * endpoint, for the optimizer and the target, which SkillOpt never calls
 * here: the rollouts are the harness's), then the run's own config, then the
 * env section, which is the bench's alone. Throws when the run's config
 * leaves no model or no endpoint.
 */
export function trainConfig(
  defaults: Config,
  user: Config,
  env: Record<string, unknown>,
  model: { name: string; openAI?: { baseURL: string; apiKey: string; model: string } },
): Config {
  const { openAI } = model;
  const fromModel = {
    optimizer: model.name,
    target: model.name,
    openai_compatible_model: openAI?.model ?? model.name,
    ...(openAI === undefined ? {} : { openai_compatible_base_url: openAI.baseURL }),
  };
  const cfg = merge(merge(defaults, { model: fromModel }), user) as Config;
  const chosen = cfg.model ?? {};
  // The provider's key goes only to the provider's endpoint (Ollama's is a placeholder it ignores).
  if (openAI !== undefined && chosen.openai_compatible_base_url === openAI.baseURL && chosen.openai_compatible_api_key === undefined) {
    chosen.openai_compatible_api_key = openAI.apiKey;
  }
  if (!chosen.openai_compatible_base_url) {
    throw new Error("no model endpoint: the --model entry's provider gives none, so give model.openai_compatible_base_url in --config");
  }
  if (!chosen.optimizer || !chosen.openai_compatible_model) throw new Error("no model: the --model entry's model, or model.optimizer and model.openai_compatible_model in --config");
  return { ...cfg, env };
}

/** `cfg` without its API keys, and the keys as the environment variables SkillOpt reads them from
 * (`model.optimizer_openai_compatible_api_key` is `OPTIMIZER_OPENAI_COMPATIBLE_API_KEY`): a key never
 * lands in the config file the output folder keeps. */
export function splitKeys(cfg: Config): { config: Config; secrets: Record<string, string> } {
  const secrets: Record<string, string> = {};
  const model: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(cfg.model ?? {})) {
    if (/(^|_)openai_compatible_api_key$/.test(key)) secrets[key.toUpperCase()] = String(value);
    else model[key] = value;
  }
  return { config: { ...cfg, model }, secrets };
}


/** The real dependencies, on the app in `app`; `home` is the user's real home folder. */
export const realTrainDeps = (app: string, home: string | undefined): TrainDeps => ({
  loadSuite: (name) => loadSuite(name, app),
  loadModels: () => loadModels(modelsPath(app)),
  resultsDir: resultsDir(app),
  // The real home, not the run's throwaway one: uv keeps its cache and its Pythons there.
  runSkillOpt: (argv, secrets) => Bun.spawn(argv, { stdout: "inherit", stderr: "inherit", env: { ...process.env, ...(home === undefined ? {} : { HOME: home }), ...ADAPTER_ENV, ...secrets } }).exited,
  print: console.log,
});

/** `mfw bench train`; returns SkillOpt's exit code. */
export async function trainCommand(opts: TrainOptions, deps: TrainDeps): Promise<number> {
  const out = opts.out ?? join(deps.resultsDir, `train-${opts.suite}-${stamp((deps.now ?? (() => new Date()))())}`);
  if (existsSync(out) && (await readdir(out)).length > 0) throw new Error(`${out} isn't empty: SkillOpt would resume from what's there, so give train a new folder`);

  // Everything that can fail on the input comes before the first write: a run that stops there leaves
  // no folder behind, which the next try with the same --out would refuse as not empty.
  const suite = await deps.loadSuite(opts.suite);
  const model = pickModels(await deps.loadModels(), [opts.model])[0]!;
  const tasks = selectTasks(suite.tasks, {});
  const skillName = opts.skill ?? soleSkill(pluginsOf(composeSuite(suite, {})));
  const plugins = pluginsOf(composeSuite(suite, { [skillName]: "on" }));
  const skill = plugins.flatMap((p) => p.skills ?? []).find((s) => s.name === skillName)!;
  const skillInit = join(out, "skill_init.md");
  const splits = join(out, "splits");
  const skilloptOut = join(out, "skillopt");
  const env = {
    name: "mercury",
    skill_init: skillInit,
    split_mode: "split_dir",
    split_dir: splits,
    out_root: skilloptOut,
    mercury_command: [process.execPath, join(import.meta.dir, "bin.ts")],
    mercury_suite: opts.suite,
    mercury_model: opts.model,
    mercury_skill: skillName,
  };
  const defaults = Bun.YAML.parse(await Bun.file(DEFAULTS_PATH).text()) as Config;
  const user = opts.config === undefined ? {} : ((Bun.YAML.parse(await Bun.file(opts.config).text()) ?? {}) as Config);
  const openAI = model.handle.provider.openAICompatible?.(model.handle);
  const { config: written, secrets } = splitKeys(trainConfig(defaults, user, env, { name: model.model, ...(openAI === undefined ? {} : { openAI }) }));

  await makeOutDir(out, deps.resultsDir);
  await writeFile(skillInit, `${skill.body}\n`);
  for (const [split, items] of Object.entries(skillOptItems(tasks))) {
    await mkdir(join(splits, split), { recursive: true });
    await writeFile(join(splits, split, "items.json"), `${JSON.stringify(items, null, 2)}\n`);
  }
  const config = join(out, "skillopt-config.yaml");
  // JSON is YAML too, and leaves nothing to SkillOpt's YAML parser to guess.
  await writeFile(config, `${JSON.stringify(written, null, 2)}\n`);

  const code = await deps.runSkillOpt(skilloptArgv(await readPin(), ["-m", "mercury_skillopt", "train", "--config", config]), secrets);
  if (code !== 0) return code;
  const bestPath = join(skilloptOut, "best_skill.md");
  if (!existsSync(bestPath)) throw new Error(`SkillOpt wrote no best skill in ${skilloptOut}, though it exited 0`);
  const best = await Bun.file(bestPath).text();
  const trained = join(out, "SKILL.md");
  await writeFile(trained, skillFile(skill, stripSkillOptMarkers(best)));
  deps.print(`trained skill: ${trained} (SkillOpt's run: ${skilloptOut})`);
  return 0;
}
