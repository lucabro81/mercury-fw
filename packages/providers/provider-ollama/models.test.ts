/**
 * Tests for the models an app declares on an Ollama server: the handles
 * `ollamaModel`/`ollamaEmbedding` return, refused at once when they can't
 * work, and the provider behind them, the one object the core calls to build,
 * describe and check them.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { MercuryEmbeddingHandle, MercuryModelHandle } from "@mercury-fw/plugin-types";
import { ollamaEmbedding, ollamaModel } from "./models.ts";

const HOST = "http://ollama.example:11434";

/** A handle's fields besides its provider. */
const fields = ({ provider: _provider, ...rest }: MercuryModelHandle | MercuryEmbeddingHandle) => rest;

let savedHost: string | undefined;
beforeEach(() => {
  savedHost = process.env.OLLAMA_HOST;
  process.env.OLLAMA_HOST = HOST;
});
afterEach(() => {
  if (savedHost === undefined) delete process.env.OLLAMA_HOST;
  else process.env.OLLAMA_HOST = savedHost;
});

describe("ollamaModel", () => {
  test("a handle with its name, its settings as given, capacity 1 when left out", () => {
    expect(fields(ollamaModel("qwen3.8:27b"))).toEqual({ kind: "language", name: "qwen3.8:27b", settings: {}, capacity: 1, backgroundSlots: 1 });
  });

  test("settings and capacity as declared; entries left undefined (empty variables) are dropped", () => {
    const handle = ollamaModel("gemma4:12b", { think: false, temperature: 0.2, topP: undefined, topK: 20, capacity: 8 });
    expect(fields(handle)).toEqual({
      kind: "language",
      name: "gemma4:12b",
      settings: { think: false, temperature: 0.2, topK: 20 },
      capacity: 8,
      backgroundSlots: 1,
    });
    expect(Object.keys(handle.settings)).toEqual(["think", "temperature", "topK"]);
  });

  test("capacity left undefined (an empty variable) is 1", () => {
    expect(ollamaModel("m", { capacity: undefined }).capacity).toBe(1);
  });

  test("the handle can't be changed afterwards", () => {
    const handle = ollamaModel("m", { temperature: 0.2 });
    expect(Object.isFrozen(handle)).toBe(true);
    expect(Object.isFrozen(handle.settings)).toBe(true);
  });

  test("an empty or missing name stops the start", () => {
    for (const name of [undefined, "", "   "]) {
      expect(() => ollamaModel(name)).toThrow("ollamaModel needs the model's name and got none: is the variable it's read from set?");
    }
  });

  test("a setting out of its range stops the start, naming the model and the entry", () => {
    expect(() => ollamaModel("qwen", { temperature: -1 })).toThrow('ollamaModel("qwen"): model.temperature must be a number from 0 up, got -1');
    expect(() => ollamaModel("qwen", { topP: 2 })).toThrow('ollamaModel("qwen"): model.topP must be a number above 0 and at most 1, got 2');
  });

  test("a capacity that isn't a whole number from 1 up stops the start", () => {
    for (const capacity of [0, -1, 1.5, Number.NaN]) {
      expect(() => ollamaModel("qwen", { capacity })).toThrow(`ollamaModel("qwen"): capacity must be a whole number from 1 up, got ${capacity}`);
    }
  });

  test("backgroundSlots as declared below the capacity; 1 when left out or empty", () => {
    expect(ollamaModel("gemma", { capacity: 8, backgroundSlots: 2 }).backgroundSlots).toBe(2);
    expect(ollamaModel("gemma", { capacity: 8, backgroundSlots: undefined }).backgroundSlots).toBe(1);
  });

  test("backgroundSlots not a whole number from 1 up, not below a capacity above 1, or not 1 with capacity 1: the start stops", () => {
    expect(() => ollamaModel("gemma", { capacity: 8, backgroundSlots: 0 })).toThrow(
      'ollamaModel("gemma"): backgroundSlots must be a whole number from 1 up, got 0',
    );
    expect(() => ollamaModel("gemma", { capacity: 8, backgroundSlots: 1.5 })).toThrow(
      'ollamaModel("gemma"): backgroundSlots must be a whole number from 1 up, got 1.5',
    );
    expect(() => ollamaModel("gemma", { capacity: 4, backgroundSlots: 4 })).toThrow('ollamaModel("gemma"): backgroundSlots must be below capacity (4), got 4');
    expect(() => ollamaModel("qwen", { backgroundSlots: 2 })).toThrow('ollamaModel("qwen"): backgroundSlots must be 1 with capacity 1, got 2');
  });
});

describe("ollamaEmbedding", () => {
  test("a handle with its name, capacity 1 when left out, frozen", () => {
    const handle = ollamaEmbedding("nomic-embed-text");
    expect(fields(handle)).toEqual({ kind: "embedding", name: "nomic-embed-text", capacity: 1 });
    expect(Object.isFrozen(handle)).toBe(true);
  });

  test("capacity as declared", () => {
    expect(ollamaEmbedding("nomic-embed-text", { capacity: 4 }).capacity).toBe(4);
  });

  test("an empty name or a bad capacity stops the start", () => {
    expect(() => ollamaEmbedding("")).toThrow("ollamaEmbedding needs the model's name and got none: is the variable it's read from set?");
    expect(() => ollamaEmbedding("e", { capacity: 0 })).toThrow('ollamaEmbedding("e"): capacity must be a whole number from 1 up, got 0');
  });
});

describe("the server's address", () => {
  test("OLLAMA_HOST when the handle doesn't say, its own host when it does, without a trailing slash", () => {
    expect(ollamaModel("m").provider.describe(ollamaModel("m"))).toContain(`on ollama ${HOST}:`);
    const other = ollamaModel("m", { host: "http://gpu.example:11434/" });
    expect(other.provider.describe(other)).toContain("on ollama http://gpu.example:11434:");
  });

  test("no host and no OLLAMA_HOST stops the start: never a default to localhost", () => {
    for (const value of [undefined, "", "  "]) {
      if (value === undefined) delete process.env.OLLAMA_HOST;
      else process.env.OLLAMA_HOST = value;
      expect(() => ollamaModel("qwen")).toThrow('ollamaModel("qwen") needs the Ollama server\'s address: pass host, or set OLLAMA_HOST');
      expect(() => ollamaEmbedding("nomic")).toThrow('ollamaEmbedding("nomic") needs the Ollama server\'s address: pass host, or set OLLAMA_HOST');
    }
  });

  test("the handles of one server share its provider; another server has its own", () => {
    const a = ollamaModel("qwen");
    expect(ollamaEmbedding("nomic").provider).toBe(a.provider);
    expect(ollamaModel("gemma", { host: `${HOST}/` }).provider).toBe(a.provider);
    expect(ollamaModel("qwen", { host: "http://gpu.example:11434" }).provider).not.toBe(a.provider);
  });
});

describe("the provider", () => {
  test("is called ollama", () => {
    expect(ollamaModel("m").provider.name).toBe("ollama");
  });

  test("builds the language model with its name and its settings as Ollama takes them", () => {
    const handle = ollamaModel("qwen", { think: false, temperature: 0.2 });
    const model = handle.provider.language(handle) as unknown as { modelId: string; settings: unknown };
    expect(model.modelId).toBe("qwen");
    expect(model.settings).toEqual({ think: false, options: { temperature: 0.2 } });
  });

  test("builds the embedding model with its name", () => {
    const handle = ollamaEmbedding("nomic");
    expect((handle.provider.embedding(handle) as unknown as { modelId: string }).modelId).toBe("nomic");
  });

  test("describes a model with its name, the server and its settings", () => {
    const handle = ollamaModel("qwen", { temperature: 0.2 });
    expect(handle.provider.describe(handle)).toBe(`qwen on ollama ${HOST}: think on, temperature 0.2`);
  });

  describe("asking the server", () => {
    let fetchSpy: ReturnType<typeof spyOn>;
    const asked: string[] = [];
    const answer = (body: unknown, status = 200) =>
      fetchSpy.mockImplementation((async (url: string) => {
        asked.push(String(url));
        return Response.json(body, { status });
      }) as never);
    beforeEach(() => {
      asked.length = 0;
      fetchSpy = spyOn(globalThis, "fetch");
    });
    afterEach(() => fetchSpy.mockRestore());

    test("health: ok when the handle's server answers, not ok when it doesn't", async () => {
      const handle = ollamaModel("qwen");
      answer({ models: [] });
      expect(await handle.provider.health(handle)).toEqual({ ok: true });
      expect(asked).toEqual([`${HOST}/api/tags`]);
      answer({}, 503);
      expect(await handle.provider.health(handle)).toEqual({ ok: false });
    });

    test("contextWindow: what the server has the model loaded with, null before it's loaded", async () => {
      const handle = ollamaModel("qwen");
      answer({ models: [{ model: "qwen", context_length: 65536 }] });
      expect(await handle.provider.contextWindow?.(handle)).toBe(65536);
      answer({ models: [] });
      expect(await handle.provider.contextWindow?.(handle)).toBeNull();
    });

    test("details: the server, the quantization and the capabilities it reports", async () => {
      const handle = ollamaModel("qwen");
      answer({ details: { quantization_level: "Q4_K_M" }, capabilities: ["tools"] });
      expect(await handle.provider.details?.(handle)).toEqual({ endpoint: HOST, quantization: "Q4_K_M", capabilities: ["tools"] });
    });
  });

  test("openAICompatible: the server's /v1, a placeholder key Ollama ignores, the model's name", () => {
    const handle = ollamaModel("qwen");
    expect(handle.provider.openAICompatible?.(handle)).toEqual({ baseURL: `${HOST}/v1`, apiKey: "ollama", model: "qwen" });
  });
});
