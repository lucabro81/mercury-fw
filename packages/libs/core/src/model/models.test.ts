/**
 * Tests for how the core turns the models an instance declares (`models` in
 * its config) into the models each role uses: each handle built once through
 * the provider it carries, `background` on `turn` when left out, and the
 * startup lines saying what runs where.
 */
import { describe, expect, test } from "bun:test";
import { fakeEmbedding, fakeModel, fakeProvider } from "./__fixtures__/fake-models.ts";
import { resolveModels } from "./models.ts";

describe("resolveModels", () => {
  test("background left out: the turn's model, built once through the handle's provider", () => {
    const provider = fakeProvider();
    const models = resolveModels({ turn: fakeModel("qwen", { temperature: 0.2, provider }) });
    expect(models.background).toBe(models.turn);
    expect(provider.built).toEqual([{ kind: "language", name: "qwen", settings: { temperature: 0.2 } }]);
    expect(models.embedding).toBeUndefined();
  });

  test("a background model of its own, and the embedding model, each through its own provider", () => {
    const local = fakeProvider({ name: "local" });
    const remote = fakeProvider({ name: "remote" });
    const models = resolveModels({
      turn: fakeModel("big", { provider: local }),
      background: fakeModel("small", { think: false, provider: remote }),
      embedding: fakeEmbedding("nomic", { provider: local }),
    });
    expect(models.background).not.toBe(models.turn);
    expect(local.built).toEqual([
      { kind: "language", name: "big", settings: {} },
      { kind: "embedding", name: "nomic" },
    ]);
    expect(remote.built).toEqual([{ kind: "language", name: "small", settings: { think: false } }]);
  });

  test("the same handle in two roles is one model", () => {
    const provider = fakeProvider();
    const main = fakeModel("qwen", { provider });
    const models = resolveModels({ turn: main, background: main });
    expect(models.background).toBe(models.turn);
    expect(provider.built).toHaveLength(1);
  });

  test("modelFor: a role's handle gives that role's model; a plugin's own handle is built once, on first ask", () => {
    const provider = fakeProvider();
    const main = fakeModel("qwen", { provider });
    const writer = fakeModel("query-writer", { capacity: 4, provider });
    const models = resolveModels({ turn: main });
    expect(models.modelFor(main)).toBe(models.turn);
    expect(provider.built).toHaveLength(1);
    const first = models.modelFor(writer);
    expect(models.modelFor(writer)).toBe(first);
    expect(provider.built.map((b) => b.name)).toEqual(["qwen", "query-writer"]);
  });

  test("two handles with the same name are two models: identity is the object", () => {
    const provider = fakeProvider();
    const models = resolveModels({ turn: fakeModel("qwen", { provider }), background: fakeModel("qwen", { think: false, provider }) });
    expect(models.background).not.toBe(models.turn);
    expect(provider.built).toHaveLength(2);
  });

  test("the roles as the startup reports them: name and capacity of each declared one", () => {
    const main = fakeModel("qwen");
    expect(resolveModels({ turn: main }).report).toEqual({
      turn: { name: "qwen", capacity: 1 },
      background: { name: "qwen", capacity: 1 },
    });
    expect(resolveModels({ turn: main, background: fakeModel("small", { capacity: 4 }), embedding: fakeEmbedding("nomic") }).report).toEqual({
      turn: { name: "qwen", capacity: 1 },
      background: { name: "small", capacity: 4 },
      embedding: { name: "nomic", capacity: 1 },
    });
  });

  test("the startup lines: each role as its provider describes it, with its capacity; background on turn said so", () => {
    const local = fakeProvider({ name: "local" });
    expect(resolveModels({ turn: fakeModel("qwen", { temperature: 0.2, provider: local }) }).describe()).toEqual([
      "[model] turn qwen on local: temperature 0.2, capacity 1",
      "[model] background: the turn's model",
    ]);
    expect(
      resolveModels({
        turn: fakeModel("big", { capacity: 8, provider: local }),
        background: fakeModel("small", { think: false, provider: local }),
        embedding: fakeEmbedding("nomic", { provider: local }),
      }).describe(),
    ).toEqual([
      "[model] turn big on local: server defaults, capacity 8",
      "[model] background small on local: think false, capacity 1",
      "[model] embedding nomic on local: capacity 1",
    ]);
  });
});
