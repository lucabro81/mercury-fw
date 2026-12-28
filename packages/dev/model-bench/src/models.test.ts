import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MercuryModelHandle, ModelServer } from "@mercury-fw/plugin-types";
import { entriesOf, loadModels, pickModels, showModel, type ModelEntry } from "./models.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-bench-models-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** A server standing for a provider package's, answering `details` as given. */
function server(details?: ModelServer["details"]): ModelServer {
  return {
    provider: "ollama",
    name: "local",
    endpoint: "http://ollama.example:11434",
    capacity: 1,
    backgroundSlots: 1,
    languageModel: () => ({}) as never,
    embeddingModel: () => ({}) as never,
    describe: (h) => h.name,
    health: async () => ({ ok: true }),
    ...(details === undefined ? {} : { details }),
  };
}

/** A language handle on `on`. */
const handle = (name: string, settings: MercuryModelHandle["settings"] = {}, on: ModelServer = server()): MercuryModelHandle => ({
  server: on,
  kind: "language",
  name,
  settings,
  capacity: 1,
});

/** A models file exporting, as its default, the object literal `body`, with a hand-made server. */
const MODELS_FILE = (body: string) => `
const server = { provider: "ollama", name: "local", endpoint: "http://o", capacity: 1, backgroundSlots: 1, languageModel: () => ({}), embeddingModel: () => ({}), describe: (h) => h.name, health: async () => ({ ok: true }) };
const model = (name, settings = {}) => ({ server, kind: "language", name, settings, capacity: 1 });
export default ${body};
`;

describe("entriesOf", () => {
  test("every model by its key, its name and settings read from the handle, think on unless it says otherwise", () => {
    const qwen = handle("qwen3.8:27b");
    const gemma = handle("gemma4:31b", { think: false, temperature: 0.7, topP: 0.9, topK: 40 });
    expect(entriesOf({ "qwen3.8": qwen, gemma4: gemma }, "models.ts")).toEqual({
      "qwen3.8": { key: "qwen3.8", handle: qwen, model: "qwen3.8:27b", settings: { think: true } },
      gemma4: { key: "gemma4", handle: gemma, model: "gemma4:31b", settings: { think: false, temperature: 0.7, topP: 0.9, topK: 40 } },
    });
  });

  test("an entry that isn't a language model is refused, naming the key and how to write one", () => {
    // A server without the contract's functions would fail only at the first turn, with an opaque error.
    for (const value of ["qwen", { name: "qwen" }, { ...handle("e"), kind: "embedding" }, { ...handle("q"), server: { name: "local" } }, null]) {
      expect(() => entriesOf({ a: value }, "models.ts")).toThrow(
        "models.ts: a isn't a language model: declare it on a provider package's server, as ollama({ name, ... }).model(...) from @mercury-fw/provider-ollama",
      );
    }
  });

  test("an export that isn't an object of models, or holds none, is refused", () => {
    expect(() => entriesOf(undefined, "models.ts")).toThrow("models.ts has no model: export them as its default, each under a key");
    expect(() => entriesOf([handle("q")], "models.ts")).toThrow("models.ts has no model: export them as its default, each under a key");
    expect(() => entriesOf({}, "models.ts")).toThrow("models.ts has no model: export them as its default, each under a key");
  });
});

describe("loadModels", () => {
  test("imports the file's default export", async () => {
    writeFileSync(join(dir, "models.ts"), MODELS_FILE(`{ "qwen3.8": model("qwen3.8:27b"), gemma4: model("gemma4:31b", { think: false }) }`));
    const models = await loadModels(join(dir, "models.ts"));
    expect(Object.keys(models)).toEqual(["qwen3.8", "gemma4"]);
    expect(models.gemma4!.settings).toEqual({ think: false });
  });

  test("a missing file says how to write one, on a provider's server, and to keep it out of git", async () => {
    const error = await loadModels(join(dir, "models.ts")).then(() => "", (err: Error) => err.message);
    expect(error).toStartWith(`no ${join(dir, "models.ts")}: export in it the models to run, each under a key of your choice for --models:`);
    expect(error).toContain('import { ollama } from "@mercury-fw/provider-ollama";');
    expect(error).toContain('"qwen3.8": local.model("qwen3.8:27b"),');
    expect(error).toEndWith("It's yours alone: keep bench/models.ts in the app's .gitignore.");
  });
});

describe("pickModels", () => {
  const all = entriesOf({ "qwen3.8": handle("qwen3.8:27b"), gemma4: handle("gemma4:31b") }, "models.ts");

  test("the entries named, in the order named", () => {
    expect(pickModels(all, ["gemma4", "qwen3.8"]).map((m) => m.key)).toEqual(["gemma4", "qwen3.8"]);
  });

  test("an unknown key is refused, listing the keys there are", () => {
    expect(() => pickModels(all, ["llama"])).toThrow('no model "llama" in models.ts (it has: qwen3.8, gemma4)');
  });

  test("a key named twice is refused", () => {
    expect(() => pickModels(all, ["gemma4", "gemma4"])).toThrow('--models names "gemma4" twice');
  });

  test("no key is refused", () => {
    expect(() => pickModels(all, [])).toThrow("--models names no model");
  });
});

describe("showModel", () => {
  /** The entry of `h` under the key `q`. */
  const entry = (h: MercuryModelHandle): ModelEntry => entriesOf({ q: h }, "models.ts").q!;

  test("what the model's server says of it: the provider, the endpoint, the quantization and the capabilities", async () => {
    const p = server(async () => ({ quantization: "Q4_K_M", capabilities: ["completion", "tools", "thinking"] }));
    expect(await showModel(entry(handle("qwen3.8:27b", {}, p)))).toEqual({
      provider: "ollama",
      endpoint: "http://ollama.example:11434",
      quantization: "Q4_K_M",
      capabilities: ["completion", "tools", "thinking"],
    });
  });

  // vLLM says no quantization, and serves a model under any name: where the weights come from is what tells two apart.
  test("where the weights come from, when the server says it", async () => {
    const p = server(async () => ({ weights: "Qwen/Qwen3.8-27B-FP8" }));
    expect(await showModel(entry(handle("qwen", {}, p)))).toMatchObject({ quantization: "", weights: "Qwen/Qwen3.8-27B-FP8" });
  });

  test("what the server doesn't say is empty", async () => {
    const silent = { provider: "ollama", endpoint: "http://ollama.example:11434", quantization: "", capabilities: [] };
    expect(await showModel(entry(handle("m", {}, server(async () => ({})))))).toEqual(silent);
    expect(await showModel(entry(handle("m")))).toEqual(silent);
  });

  test("a server that hasn't the model is an error naming the model's key", async () => {
    const p = server(async () => {
      throw new Error("http://ollama.example:11434 has no qwen3.8:27b (/api/show answered 404)");
    });
    await expect(showModel(entry(handle("qwen3.8:27b", {}, p)))).rejects.toThrow("q: http://ollama.example:11434 has no qwen3.8:27b (/api/show answered 404)");
  });
});
