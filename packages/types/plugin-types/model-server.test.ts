/**
 * Tests for what every provider package declares its servers with: the
 * address and its variable, the limits, names and settings refused at once
 * when they can't work, and the handles of the models declared on a server.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { EmbeddingModel, LanguageModel } from "ai";
import { declareServer, serverAddress, type MercuryEmbeddingHandle, type MercuryModelHandle, type ServerDeclaration } from "./index.ts";

/** A server of the made-up provider `engine`, with what a test gives of it. */
const engine = (over: Partial<ServerDeclaration> = {}) =>
  declareServer({
    provider: "engine",
    name: "gb10",
    endpoint: "http://engine.example:9000",
    languageModel: () => "language" as unknown as LanguageModel,
    embeddingModel: () => "embedding" as unknown as EmbeddingModel,
    health: async () => ({ ok: true }),
    ...over,
  });

/** A handle's fields besides its server. */
const fields = ({ server: _server, ...rest }: MercuryModelHandle | MercuryEmbeddingHandle) => rest;

describe("serverAddress", () => {
  const VARIABLE = "ENGINE_TEST_HOST";
  const address = (host?: string, name = "gb10") => serverAddress({ provider: "engine", engine: "Engine", name, host, variable: VARIABLE });
  beforeEach(() => {
    process.env[VARIABLE] = "http://from-env.example:9000/";
  });
  afterEach(() => {
    delete process.env[VARIABLE];
  });

  test("the host given, the variable when there's none, without trailing slashes or spaces", () => {
    expect(address(" http://own.example:1// ")).toBe("http://own.example:1");
    expect(address()).toBe("http://from-env.example:9000");
  });

  test("neither stops the start: never a default", () => {
    for (const value of [undefined, "", "  "]) {
      if (value === undefined) delete process.env[VARIABLE];
      else process.env[VARIABLE] = value;
      expect(() => address()).toThrow(`engine("gb10") needs the Engine server's address: pass host, or set ${VARIABLE}`);
    }
  });

  // A host read from an empty variable of the app's own must not send the models to the default server.
  test("a host given empty stops the start instead of falling back to the variable", () => {
    expect(() => address("")).toThrow(`engine("gb10") needs the Engine server's address: pass host, or set ${VARIABLE}`);
  });

  test("a server without a name is refused for that first", () => {
    delete process.env[VARIABLE];
    expect(() => address(undefined, " ")).toThrow("engine needs a name for the server: engine({ name: ... }), how the startup lines and the errors call it");
  });
});

describe("declareServer", () => {
  test("a frozen server, one request at a time when nothing else is said", () => {
    const server = engine();
    expect(server).toMatchObject({ provider: "engine", name: "gb10", endpoint: "http://engine.example:9000", capacity: 1, backgroundSlots: 1 });
    expect(Object.isFrozen(server)).toBe(true);
    expect(engine({ capacity: 8, backgroundSlots: 2 })).toMatchObject({ capacity: 8, backgroundSlots: 2 });
    expect(engine({ capacity: undefined, backgroundSlots: undefined })).toMatchObject({ capacity: 1, backgroundSlots: 1 });
  });

  test("what the server can't tell stays out, what it can is the provider's own function", async () => {
    expect(Object.keys(engine())).not.toContain("contextWindow");
    expect(Object.keys(engine())).not.toContain("details");
    expect(Object.keys(engine())).not.toContain("openAICompatible");
    const server = engine({ contextWindow: async () => 32768, details: async () => ({ weights: "org/model" }) });
    const handle = server.model("m");
    expect(await server.contextWindow?.(handle)).toBe(32768);
    expect(await server.details?.(handle)).toEqual({ weights: "org/model" });
    expect(server.languageModel(handle) as unknown).toBe("language");
    expect(await server.health()).toEqual({ ok: true });
  });

  test("a missing name, or slots that can't work, stop the start", () => {
    for (const name of [undefined, "", "   "]) {
      expect(() => engine({ name: name as string })).toThrow("engine needs a name for the server: engine({ name: ... })");
    }
    for (const capacity of [0, -1, 1.5, Number.NaN]) {
      expect(() => engine({ capacity })).toThrow(`engine("gb10"): capacity must be a whole number from 1 up, got ${capacity}`);
    }
    expect(() => engine({ capacity: 8, backgroundSlots: 0 })).toThrow('engine("gb10"): backgroundSlots must be a whole number from 1 up, got 0');
    expect(() => engine({ capacity: 4, backgroundSlots: 4 })).toThrow('engine("gb10"): backgroundSlots must be below capacity (4), got 4');
    expect(() => engine({ backgroundSlots: 2 })).toThrow('engine("gb10"): backgroundSlots must be 1 with capacity 1, got 2');
  });
});

describe("server.model", () => {
  test("a frozen handle on the server: its settings without the ones left undefined, its cap or the server's capacity", () => {
    const server = engine({ capacity: 4 });
    const handle = server.model("m", { think: false, temperature: 0.2, topP: undefined, topK: 20, capacity: 2 });
    expect(handle.server).toBe(server);
    expect(fields(handle)).toEqual({ kind: "language", name: "m", settings: { think: false, temperature: 0.2, topK: 20 }, capacity: 2 });
    expect(Object.keys(handle.settings)).toEqual(["think", "temperature", "topK"]);
    expect(Object.isFrozen(handle) && Object.isFrozen(handle.settings)).toBe(true);
    expect(fields(server.model("m"))).toEqual({ kind: "language", name: "m", settings: {}, capacity: 4 });
  });

  test("the edges of each setting's range are fine, and past them the start stops, naming the entry", () => {
    const server = engine();
    expect(server.model("m", { temperature: 0, topP: 1, topK: 1 }).settings).toEqual({ temperature: 0, topP: 1, topK: 1 });
    const refused = (settings: object, message: string) => expect(() => server.model("m", settings)).toThrow(`engine("gb10").model("m"): model.${message}`);
    refused({ temperature: -1 }, "temperature must be a number from 0 up, got -1");
    refused({ temperature: Number.NaN }, "temperature must be a number from 0 up, got NaN");
    refused({ topP: 0 }, "topP must be a number above 0 and at most 1, got 0");
    refused({ topP: 1.5 }, "topP must be a number above 0 and at most 1, got 1.5");
    refused({ topK: 2.5 }, "topK must be a whole number from 1 up, got 2.5");
    refused({ topK: 0 }, "topK must be a whole number from 1 up, got 0");
  });

  test("a missing name or a cap past the server's stops the start", () => {
    const server = engine({ capacity: 2 });
    for (const name of [undefined, "", "   "]) {
      expect(() => server.model(name)).toThrow('engine("gb10").model needs the model\'s name and got none: is the variable it\'s read from set?');
    }
    for (const capacity of [0, 1.5, 3]) {
      expect(() => server.model("m", { capacity })).toThrow(`engine("gb10").model("m"): capacity must be a whole number from 1 to the server's (2), got ${capacity}`);
    }
  });
});

describe("server.embedding", () => {
  test("a frozen handle on the server, with its cap or the server's capacity", () => {
    const server = engine({ capacity: 4 });
    expect(server.embedding("e").server).toBe(server);
    expect(fields(server.embedding("e"))).toEqual({ kind: "embedding", name: "e", capacity: 4 });
    expect(server.embedding("e", { capacity: 1 }).capacity).toBe(1);
    expect(Object.isFrozen(server.embedding("e"))).toBe(true);
    expect(() => server.embedding("")).toThrow('engine("gb10").embedding needs the model\'s name and got none');
    expect(() => server.embedding("e", { capacity: 5 })).toThrow('engine("gb10").embedding("e"): capacity must be a whole number from 1 to the server\'s (4), got 5');
  });
});

describe("server.describe", () => {
  const said = (settings: object) => {
    const server = engine();
    return server.describe(server.model("m", settings));
  };

  test("whether it reasons, then the settings that are set, in a fixed order", () => {
    expect(said({})).toBe("think on, server defaults");
    expect(said({ think: false })).toBe("think off, server defaults");
    expect(said({ topK: 20, temperature: 0.2 })).toBe("think on, temperature 0.2, top_k 20");
    expect(said({ think: false, temperature: 0, topP: 0.8, topK: 20 })).toBe("think off, temperature 0, top_p 0.8, top_k 20");
  });
});
