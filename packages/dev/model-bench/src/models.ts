/**
 * The models a run can use: the default export of the app's `bench/models.ts`
 * (each person writes their own; it isn't versioned), every model under a key
 * picked with `--models`, declared on a server of a provider package as in
 * the app's config, and what that server says of it, recorded with the run.
 */
import { pathToFileURL } from "node:url";
import type { MercuryModel } from "@mercury-fw/core";
import type { MercuryModelHandle } from "@mercury-fw/plugin-types";

/** One model of `models.ts`, under its key. */
export type ModelEntry = {
  key: string;
  /** The model as its server declared it. */
  handle: MercuryModelHandle;
  /** Its name on its server. */
  model: string;
  /** Its settings, think on unless it says otherwise. */
  settings: MercuryModel;
};

/** What a model's server says of it: its provider, where it runs, its quantization and what it can do, empty when it doesn't say, and where its weights come from, left out when it doesn't. */
export type ModelShown = { provider: string; endpoint: string; quantization: string; weights?: string; capabilities: string[] };

/** A model as a run records it. */
export type RunModel = ModelEntry & ModelShown;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether `value` is a language model's handle, as a provider package makes it: its server with the contract's functions. */
function isLanguageHandle(value: unknown): value is MercuryModelHandle {
  if (!isObject(value) || value.kind !== "language" || typeof value.name !== "string" || !isObject(value.settings)) return false;
  const server = value.server;
  return isObject(server) && ["languageModel", "describe", "health"].every((fn) => typeof server[fn] === "function");
}

/** The models of `exported` (a models file's default export, read from `source`), by key, in the file's order. */
export function entriesOf(exported: unknown, source: string): Record<string, ModelEntry> {
  if (!isObject(exported) || Object.keys(exported).length === 0) throw new Error(`${source} has no model: export them as its default, each under a key`);
  return Object.fromEntries(
    Object.entries(exported).map(([key, value]) => {
      if (!isLanguageHandle(value)) {
        throw new Error(
          `${source}: ${key} isn't a language model: declare it on a provider package's server, as ollama({ name, ... }).model(...) from @mercury-fw/provider-ollama`,
        );
      }
      return [key, { key, handle: value, model: value.name, settings: { think: true, ...value.settings } }];
    }),
  );
}

/** The models file a missing one is shown how to write with. */
const EXAMPLE = `import { ollama } from "@mercury-fw/provider-ollama";

const local = ollama({ name: "local", host: "http://localhost:11434" });

export default {
  "qwen3.8": local.model("qwen3.8:27b"),
};`;

/** The models file at `path`; throws, showing how to write one, when there's none. */
export async function loadModels(path: string): Promise<Record<string, ModelEntry>> {
  if (!(await Bun.file(path).exists())) {
    throw new Error(
      `no ${path}: export in it the models to run, each under a key of your choice for --models:\n\n${EXAMPLE}\n\nIt's yours alone: keep bench/models.ts in the app's .gitignore.`,
    );
  }
  const module = (await import(pathToFileURL(path).href)) as { default?: unknown };
  return entriesOf(module.default, path);
}

/** The entries `keys` name, in their order; throws on none, on a key named twice and on a key `all` hasn't. */
export function pickModels(all: Record<string, ModelEntry>, keys: string[]): ModelEntry[] {
  if (keys.length === 0) throw new Error("--models names no model");
  return keys.map((key, i) => {
    if (keys.indexOf(key) !== i) throw new Error(`--models names "${key}" twice`);
    const entry = all[key];
    if (entry === undefined) throw new Error(`no model "${key}" in models.ts (it has: ${Object.keys(all).join(", ")})`);
    return entry;
  });
}

/** What `entry`'s server says of it; throws, naming the entry's key, when the server hasn't the model. */
export async function showModel(entry: ModelEntry): Promise<ModelShown> {
  const { server } = entry.handle;
  try {
    const details = await server.details?.(entry.handle);
    return {
      provider: server.provider,
      endpoint: server.endpoint,
      quantization: details?.quantization ?? "",
      ...(details?.weights === undefined ? {} : { weights: details.weights }),
      capabilities: details?.capabilities ?? [],
    };
  } catch (err) {
    throw new Error(`${entry.key}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
