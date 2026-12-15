/**
 * The models a run can use: the entries of the app's `bench/models.yaml`
 * (each person lists their own; it isn't versioned), picked by key with `--models`, and what the model's Ollama says of
 * it (`/api/show`), recorded with the run.
 */
import type { MercuryModel } from "@mercury-fw/core";

/** One model as `models.yaml` gives it, under its key. */
export type ModelEntry = {
  key: string;
  /** Its name on the Ollama at `host`. */
  model: string;
  /** The Ollama-compatible endpoint, without a trailing slash. */
  host: string;
  /** Think (on unless the entry says otherwise) and the sampling the entry sets. */
  settings: MercuryModel;
};

/** What Ollama says of a model: its quantization and what it can do. */
export type ModelShown = { quantization: string; capabilities: string[] };

/** A model as a run records it. */
export type RunModel = ModelEntry & ModelShown;

const FIELDS = ["model", "host", "think", "temperature", "topP", "topK"];
const NUMBERS = ["temperature", "topP", "topK"] as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** The entry `key` from its YAML `value`; throws, naming `source` and the key, when it isn't one. */
function parseEntry(key: string, value: unknown, source: string): ModelEntry {
  if (!isObject(value)) throw new Error(`${source}: ${key} isn't a model entry`);
  const unknown = Object.keys(value).find((field) => !FIELDS.includes(field));
  if (unknown !== undefined) throw new Error(`${source}: ${key} has an unknown field, ${unknown} (it takes ${FIELDS.join(", ")})`);
  if (!isText(value.model)) throw new Error(`${source}: ${key} has no model`);
  if (!isText(value.host)) throw new Error(`${source}: ${key} has no host`);
  if (value.think !== undefined && typeof value.think !== "boolean") throw new Error(`${source}: ${key}'s think isn't true or false`);
  const settings: MercuryModel = { think: value.think ?? true };
  for (const field of NUMBERS) {
    const number = value[field];
    if (number === undefined) continue;
    if (typeof number !== "number") throw new Error(`${source}: ${key}'s ${field} isn't a number`);
    settings[field] = number;
  }
  return { key, model: value.model.trim(), host: value.host.trim().replace(/\/+$/, ""), settings };
}

/** The entries of the models file `text` (read from `source`), by key, in the file's order. */
export function parseModels(text: string, source: string): Record<string, ModelEntry> {
  const data = Bun.YAML.parse(text) as unknown;
  if (!isObject(data) || Object.keys(data).length === 0) throw new Error(`${source} has no model`);
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, parseEntry(key, value, source)]));
}

/** The entry a missing models file is shown how to write with. */
const EXAMPLE = `qwen3.8:
  model: qwen3.8:27b              # its name on the endpoint
  host: http://localhost:11434    # an Ollama-compatible endpoint`;

/** The models file at `path`; throws, showing how to write one, when there's none. */
export async function loadModels(path: string): Promise<Record<string, ModelEntry>> {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw new Error(
      `no ${path}: list in it the models to run, each under a key of your choice for --models:\n\n${EXAMPLE}\n\nIt's yours alone: keep bench/models.yaml in the app's .gitignore.`,
    );
  }
  return parseModels(await file.text(), path);
}

/** The entries `keys` name, in their order; throws on none, on a key named twice and on a key `all` hasn't. */
export function pickModels(all: Record<string, ModelEntry>, keys: string[]): ModelEntry[] {
  if (keys.length === 0) throw new Error("--models names no model");
  return keys.map((key, i) => {
    if (keys.indexOf(key) !== i) throw new Error(`--models names "${key}" twice`);
    const entry = all[key];
    if (entry === undefined) throw new Error(`no model "${key}" in models.yaml (it has: ${Object.keys(all).join(", ")})`);
    return entry;
  });
}

/** What `fetch` takes here: a POST with a JSON body. */
type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<Response>;

/** What `entry`'s Ollama says of it (`/api/show`); throws, naming the model and the host, when it doesn't answer or hasn't the model. */
export async function showModel(entry: ModelEntry, fetcher: Fetcher = fetch): Promise<ModelShown> {
  let response: Response;
  try {
    response = await fetcher(`${entry.host}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: entry.model }) });
  } catch (err) {
    throw new Error(`${entry.key}: ${entry.host} didn't answer: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!response.ok) throw new Error(`${entry.key}: ${entry.host} has no ${entry.model} (/api/show answered ${response.status})`);
  const data = (await response.json()) as { details?: { quantization_level?: unknown }; capabilities?: unknown };
  const quantization = typeof data.details?.quantization_level === "string" ? data.details.quantization_level : "";
  const capabilities = Array.isArray(data.capabilities) ? data.capabilities.filter((c): c is string => typeof c === "string") : [];
  return { quantization, capabilities };
}
