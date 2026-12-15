import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadModels, parseModels, pickModels, showModel, type ModelEntry } from "./models.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "model-bench-models-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const YAML = `
qwen3.8:
  model: qwen3.8:27b
  host: http://ollama.example:11434
gemma4:
  model: gemma4:31b
  host: http://ollama.example:11434/
  think: false
  temperature: 0.7
  topP: 0.9
  topK: 40
`;

describe("parseModels", () => {
  test("every entry by its key: model, host without a trailing slash, settings (think on unless said)", () => {
    expect(parseModels(YAML, "models.yaml")).toEqual({
      "qwen3.8": { key: "qwen3.8", model: "qwen3.8:27b", host: "http://ollama.example:11434", settings: { think: true } },
      gemma4: { key: "gemma4", model: "gemma4:31b", host: "http://ollama.example:11434", settings: { think: false, temperature: 0.7, topP: 0.9, topK: 40 } },
    });
  });

  test("an entry without model or host is refused, naming the key", () => {
    expect(() => parseModels("a:\n  host: http://h\n", "models.yaml")).toThrow("models.yaml: a has no model");
    expect(() => parseModels("a:\n  model: m\n", "models.yaml")).toThrow("models.yaml: a has no host");
  });

  test("a setting of the wrong kind is refused, naming the key and the field", () => {
    expect(() => parseModels("a:\n  model: m\n  host: http://h\n  think: maybe\n", "models.yaml")).toThrow("models.yaml: a's think isn't true or false");
    expect(() => parseModels("a:\n  model: m\n  host: http://h\n  temperature: hot\n", "models.yaml")).toThrow("models.yaml: a's temperature isn't a number");
    expect(() => parseModels("a:\n  model: m\n  host: http://h\n  topK: [1]\n", "models.yaml")).toThrow("models.yaml: a's topK isn't a number");
  });

  test("an unknown field is refused: a typo would silently run the model's own value", () => {
    expect(() => parseModels("a:\n  model: m\n  host: http://h\n  top_p: 0.9\n", "models.yaml")).toThrow("models.yaml: a has an unknown field, top_p (it takes model, host, think, temperature, topP, topK)");
  });

  test("an entry that isn't a mapping, or a file with no entry, is refused", () => {
    expect(() => parseModels("a: qwen\n", "models.yaml")).toThrow("models.yaml: a isn't a model entry");
    expect(() => parseModels("", "models.yaml")).toThrow("models.yaml has no model");
    expect(() => parseModels("- a\n", "models.yaml")).toThrow("models.yaml has no model");
  });
});

describe("loadModels", () => {
  test("reads the file", async () => {
    writeFileSync(join(dir, "models.yaml"), YAML);
    expect(Object.keys(await loadModels(join(dir, "models.yaml")))).toEqual(["qwen3.8", "gemma4"]);
  });

  test("a missing file says how to write one, with an entry the bench reads", async () => {
    const error = await loadModels(join(dir, "models.yaml")).then(() => "", (err: Error) => err.message);
    expect(error).toStartWith(`no ${join(dir, "models.yaml")}: list in it the models to run, each under a key of your choice for --models:`);
    expect(error).toEndWith("It's yours alone: keep bench/models.yaml in the app's .gitignore.");
    const example = error.split("\n\n")[1]!;
    expect(parseModels(example, "the example")).toEqual({ "qwen3.8": { key: "qwen3.8", model: "qwen3.8:27b", host: "http://localhost:11434", settings: { think: true } } });
  });
});

describe("pickModels", () => {
  const all = parseModels(YAML, "models.yaml");

  test("the entries named, in the order named", () => {
    expect(pickModels(all, ["gemma4", "qwen3.8"]).map((m) => m.key)).toEqual(["gemma4", "qwen3.8"]);
  });

  test("an unknown key is refused, listing the keys there are", () => {
    expect(() => pickModels(all, ["llama"])).toThrow('no model "llama" in models.yaml (it has: qwen3.8, gemma4)');
  });

  test("a key named twice is refused", () => {
    expect(() => pickModels(all, ["gemma4", "gemma4"])).toThrow('--models names "gemma4" twice');
  });

  test("no key is refused", () => {
    expect(() => pickModels(all, [])).toThrow("--models names no model");
  });
});

describe("showModel", () => {
  const entry: ModelEntry = { key: "q", model: "qwen3.8:27b", host: "http://ollama.example:11434", settings: { think: true } };

  test("asks the host's /api/show for the model, and keeps its quantization and capabilities", async () => {
    const asked: Array<[string, unknown]> = [];
    const fetcher = async (url: string, init: { body: string }) => {
      asked.push([url, JSON.parse(init.body)]);
      return Response.json({ details: { quantization_level: "Q4_K_M" }, capabilities: ["completion", "tools", "thinking"] });
    };
    expect(await showModel(entry, fetcher)).toEqual({ quantization: "Q4_K_M", capabilities: ["completion", "tools", "thinking"] });
    expect(asked).toEqual([["http://ollama.example:11434/api/show", { model: "qwen3.8:27b" }]]);
  });

  test("fields Ollama didn't send are empty", async () => {
    expect(await showModel(entry, async () => Response.json({}))).toEqual({ quantization: "", capabilities: [] });
  });

  test("a host that refuses or answers an error is an error naming the model and the host", async () => {
    await expect(showModel(entry, async () => new Response("not found", { status: 404 }))).rejects.toThrow(
      "q: http://ollama.example:11434 has no qwen3.8:27b (/api/show answered 404)",
    );
    await expect(
      showModel(entry, async () => {
        throw new Error("connection refused");
      }),
    ).rejects.toThrow("q: http://ollama.example:11434 didn't answer: connection refused");
  });
});
