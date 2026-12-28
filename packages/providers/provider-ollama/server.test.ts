/**
 * Tests for an Ollama server as an app declares it: `ollama(...)`, refused at
 * once when it can't work, the models declared on it, and what the core calls
 * to build, describe and check them.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { MercuryEmbeddingHandle, MercuryModelHandle } from "@mercury-fw/plugin-types";
import { ollama } from "./server.ts";

const HOST = "http://ollama.example:11434";

/** A handle's fields besides its server. */
const fields = ({ server: _server, ...rest }: MercuryModelHandle | MercuryEmbeddingHandle) => rest;

let savedHost: string | undefined;
beforeEach(() => {
  savedHost = process.env.OLLAMA_HOST;
  process.env.OLLAMA_HOST = HOST;
});
afterEach(() => {
  if (savedHost === undefined) delete process.env.OLLAMA_HOST;
  else process.env.OLLAMA_HOST = savedHost;
});

describe("ollama", () => {
  test("a server with its name, on OLLAMA_HOST, one request at a time when nothing else is said", () => {
    const server = ollama({ name: "gb10" });
    expect(server).toMatchObject({ provider: "ollama", name: "gb10", endpoint: HOST, capacity: 1, backgroundSlots: 1 });
    // Ollama limits nothing per minute.
    expect(server.limits).toBeUndefined();
    expect(Object.isFrozen(server)).toBe(true);
  });

  test("capacity and background slots as declared; left undefined (empty variables) they're 1", () => {
    expect(ollama({ name: "gb10", capacity: 8, backgroundSlots: 2 })).toMatchObject({ capacity: 8, backgroundSlots: 2 });
    expect(ollama({ name: "gb10", capacity: undefined, backgroundSlots: undefined })).toMatchObject({ capacity: 1, backgroundSlots: 1 });
  });

  test("its own host when it names one, without a trailing slash either way", () => {
    expect(ollama({ name: "gpu", host: "http://gpu.example:11434/" }).endpoint).toBe("http://gpu.example:11434");
    process.env.OLLAMA_HOST = `${HOST}/`;
    expect(ollama({ name: "gb10" }).endpoint).toBe(HOST);
  });

  test("no host and no OLLAMA_HOST stops the start: never a default to localhost", () => {
    for (const value of [undefined, "", "  "]) {
      if (value === undefined) delete process.env.OLLAMA_HOST;
      else process.env.OLLAMA_HOST = value;
      expect(() => ollama({ name: "gb10" })).toThrow('ollama("gb10") needs the Ollama server\'s address: pass host, or set OLLAMA_HOST');
    }
  });

  test("no name stops the start: a server isn't named after its address", () => {
    for (const name of [undefined, "", "   "]) {
      expect(() => ollama({ name: name as string })).toThrow("ollama needs a name for the server: ollama({ name: ... }), how the startup lines and the errors call it");
    }
  });

  test("a capacity or background slots that can't work stop the start, naming the server", () => {
    for (const capacity of [0, -1, 1.5, Number.NaN]) {
      expect(() => ollama({ name: "gb10", capacity })).toThrow(`ollama("gb10"): capacity must be a whole number from 1 up, got ${capacity}`);
    }
    expect(() => ollama({ name: "gb10", capacity: 8, backgroundSlots: 0 })).toThrow('ollama("gb10"): backgroundSlots must be a whole number from 1 up, got 0');
    expect(() => ollama({ name: "gb10", capacity: 4, backgroundSlots: 4 })).toThrow('ollama("gb10"): backgroundSlots must be below capacity (4), got 4');
    expect(() => ollama({ name: "gb10", backgroundSlots: 2 })).toThrow('ollama("gb10"): backgroundSlots must be 1 with capacity 1, got 2');
  });
});

describe("server.model", () => {
  test("a handle on the server with its name, its settings as given, the server's capacity when it has no cap", () => {
    const gb10 = ollama({ name: "gb10", capacity: 4 });
    const handle = gb10.model("qwen3.8:27b");
    expect(handle.server).toBe(gb10);
    expect(fields(handle)).toEqual({ kind: "language", name: "qwen3.8:27b", settings: {}, capacity: 4 });
  });

  test("settings and cap as declared; entries left undefined (empty variables) are dropped", () => {
    const handle = ollama({ name: "gb10", capacity: 8 }).model("gemma4:12b", { think: false, temperature: 0.2, topP: undefined, topK: 20, capacity: 2 });
    expect(fields(handle)).toEqual({ kind: "language", name: "gemma4:12b", settings: { think: false, temperature: 0.2, topK: 20 }, capacity: 2 });
    expect(Object.keys(handle.settings)).toEqual(["think", "temperature", "topK"]);
  });

  test("the handle can't be changed afterwards", () => {
    const handle = ollama({ name: "gb10" }).model("m", { temperature: 0.2 });
    expect(Object.isFrozen(handle)).toBe(true);
    expect(Object.isFrozen(handle.settings)).toBe(true);
  });

  test("an empty or missing name stops the start", () => {
    for (const name of [undefined, "", "   "]) {
      expect(() => ollama({ name: "gb10" }).model(name)).toThrow('ollama("gb10").model needs the model\'s name and got none: is the variable it\'s read from set?');
    }
  });

  test("a setting out of its range stops the start, naming the server, the model and the entry", () => {
    const gb10 = ollama({ name: "gb10" });
    expect(() => gb10.model("qwen", { temperature: -1 })).toThrow('ollama("gb10").model("qwen"): model.temperature must be a number from 0 up, got -1');
    expect(() => gb10.model("qwen", { topP: 2 })).toThrow('ollama("gb10").model("qwen"): model.topP must be a number above 0 and at most 1, got 2');
  });

  test("a cap that isn't a whole number from 1 to the server's capacity stops the start", () => {
    for (const capacity of [0, 1.5, 3]) {
      expect(() => ollama({ name: "gb10", capacity: 2 }).model("qwen", { capacity })).toThrow(
        `ollama("gb10").model("qwen"): capacity must be a whole number from 1 to the server's (2), got ${capacity}`,
      );
    }
  });
});

describe("server.embedding", () => {
  test("a frozen handle on the server, with its cap or the server's capacity", () => {
    const gb10 = ollama({ name: "gb10", capacity: 4 });
    const handle = gb10.embedding("nomic-embed-text");
    expect(handle.server).toBe(gb10);
    expect(fields(handle)).toEqual({ kind: "embedding", name: "nomic-embed-text", capacity: 4 });
    expect(Object.isFrozen(handle)).toBe(true);
    expect(gb10.embedding("nomic-embed-text", { capacity: 2 }).capacity).toBe(2);
  });

  test("an empty name or a bad cap stops the start", () => {
    const gb10 = ollama({ name: "gb10" });
    expect(() => gb10.embedding("")).toThrow('ollama("gb10").embedding needs the model\'s name and got none: is the variable it\'s read from set?');
    expect(() => gb10.embedding("e", { capacity: 2 })).toThrow('ollama("gb10").embedding("e"): capacity must be a whole number from 1 to the server\'s (1), got 2');
  });
});

describe("what the core calls", () => {
  test("builds the language model with its name and its settings as Ollama takes them", () => {
    const handle = ollama({ name: "gb10" }).model("qwen", { think: false, temperature: 0.2 });
    const model = handle.server.languageModel(handle) as unknown as { modelId: string; settings: unknown };
    expect(model.modelId).toBe("qwen");
    expect(model.settings).toEqual({ think: false, options: { temperature: 0.2 } });
  });

  test("builds the embedding model with its name", () => {
    const handle = ollama({ name: "gb10" }).embedding("nomic");
    expect((handle.server.embeddingModel(handle) as unknown as { modelId: string }).modelId).toBe("nomic");
  });

  test("describes a model's settings", () => {
    const handle = ollama({ name: "gb10" }).model("qwen", { temperature: 0.2 });
    expect(handle.server.describe(handle)).toBe("think on, temperature 0.2");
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

    test("health: ok when the server answers, not ok when it doesn't", async () => {
      const server = ollama({ name: "gb10" });
      answer({ models: [] });
      expect(await server.health()).toEqual({ ok: true });
      expect(asked).toEqual([`${HOST}/api/tags`]);
      answer({}, 503);
      expect(await server.health()).toEqual({ ok: false });
    });

    test("contextWindow: what the server has the model loaded with, null before it's loaded", async () => {
      const server = ollama({ name: "gb10" });
      const handle = server.model("qwen");
      answer({ models: [{ model: "qwen", context_length: 65536 }] });
      expect(await server.contextWindow?.(handle)).toBe(65536);
      answer({ models: [] });
      expect(await server.contextWindow?.(handle)).toBeNull();
    });

    test("details: the quantization and the capabilities it reports", async () => {
      const server = ollama({ name: "gb10" });
      answer({ details: { quantization_level: "Q4_K_M" }, capabilities: ["tools"] });
      expect(await server.details?.(server.model("qwen"))).toEqual({ quantization: "Q4_K_M", capabilities: ["tools"] });
    });
  });

  test("openAICompatible: the server's /v1, a placeholder key Ollama ignores, the model's name", () => {
    const server = ollama({ name: "gb10" });
    expect(server.openAICompatible?.(server.model("qwen"))).toEqual({ baseURL: `${HOST}/v1`, apiKey: "ollama", model: "qwen" });
  });
});
