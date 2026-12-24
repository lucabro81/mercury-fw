/**
 * Tests for how the core turns the models an instance declares (`models` in
 * its config) into the models each role uses: each handle built once through
 * the server it carries, `background` on `turn` when left out, and the
 * startup lines saying what runs where.
 */
import { describe, expect, test } from "bun:test";
import { fakeEmbedding, fakeModel, fakeServer } from "./__fixtures__/fake-models.ts";
import { resolveModels } from "./models.ts";

describe("resolveModels", () => {
  test("background left out: the turn's model, built once through the handle's server", () => {
    const server = fakeServer();
    const models = resolveModels({ turn: fakeModel("qwen", { temperature: 0.2, server }) });
    expect(models.background).toBe(models.turn);
    expect(server.built).toEqual([{ kind: "language", name: "qwen", settings: { temperature: 0.2 } }]);
    expect(models.embedding).toBeUndefined();
  });

  test("a background model of its own, and the embedding model, each through its own server", () => {
    const local = fakeServer({ name: "local" });
    const remote = fakeServer({ name: "remote" });
    const models = resolveModels({
      turn: fakeModel("big", { server: local }),
      background: fakeModel("small", { think: false, server: remote }),
      embedding: fakeEmbedding("nomic", { server: local }),
    });
    expect(models.background).not.toBe(models.turn);
    expect(local.built).toEqual([
      { kind: "language", name: "big", settings: {} },
      { kind: "embedding", name: "nomic" },
    ]);
    expect(remote.built).toEqual([{ kind: "language", name: "small", settings: { think: false } }]);
  });

  test("the same handle in two roles is one model", () => {
    const server = fakeServer();
    const main = fakeModel("qwen", { server });
    const models = resolveModels({ turn: main, background: main });
    expect(models.background).toBe(models.turn);
    expect(server.built).toHaveLength(1);
  });

  test("modelFor: a role's handle gives that role's model; a plugin's own handle is built once, on first ask", () => {
    const server = fakeServer();
    const main = fakeModel("qwen", { server });
    const writer = fakeModel("query-writer", { server });
    const models = resolveModels({ turn: main });
    expect(models.modelFor(main)).toBe(models.turn);
    expect(server.built).toHaveLength(1);
    const first = models.modelFor(writer);
    expect(models.modelFor(writer)).toBe(first);
    expect(server.built.map((b) => b.name)).toEqual(["qwen", "query-writer"]);
  });

  test("two handles with the same name are two models: identity is the object", () => {
    const server = fakeServer();
    const models = resolveModels({ turn: fakeModel("qwen", { server }), background: fakeModel("qwen", { think: false, server }) });
    expect(models.background).not.toBe(models.turn);
    expect(server.built).toHaveLength(2);
  });

  test("the roles as the startup reports them: name, server and cap of each declared one", () => {
    const gpu = fakeServer({ name: "gpu", capacity: 4 });
    const main = fakeModel("qwen", { server: gpu });
    expect(resolveModels({ turn: main }).report).toEqual({
      turn: { name: "qwen", server: "gpu", capacity: 4 },
      background: { name: "qwen", server: "gpu", capacity: 4 },
    });
    expect(
      resolveModels({ turn: main, background: fakeModel("small", { server: gpu, capacity: 1 }), embedding: fakeEmbedding("nomic", { server: fakeServer({ name: "cpu" }) }) }).report,
    ).toEqual({
      turn: { name: "qwen", server: "gpu", capacity: 4 },
      background: { name: "small", server: "gpu", capacity: 1 },
      embedding: { name: "nomic", server: "cpu", capacity: 1 },
    });
  });

  test("the declared servers, each once", () => {
    const gpu = fakeServer({ name: "gpu" });
    const cpu = fakeServer({ name: "cpu" });
    const models = resolveModels({ turn: fakeModel("big", { server: gpu }), background: fakeModel("small", { server: gpu }), embedding: fakeEmbedding("nomic", { server: cpu }) });
    expect(models.servers).toEqual([gpu, cpu]);
  });

  test("the startup lines: each server with its limits, then each role on its server; background on turn said so", () => {
    const local = fakeServer({ name: "local" });
    expect(resolveModels({ turn: fakeModel("qwen", { temperature: 0.2, server: local }) }).describe()).toEqual([
      "[server] local: fake at http://local.example, capacity 1",
      "[model] turn qwen on local: temperature 0.2",
      "[model] background: the turn's model",
    ]);
    const gpu = fakeServer({ name: "gpu", capacity: 8, backgroundSlots: 2 });
    const api = fakeServer({ name: "api", capacity: 4, limits: { requestsPerMinute: 60, tokensPerMinute: 100_000 } });
    expect(
      resolveModels({
        turn: fakeModel("big", { server: gpu }),
        background: fakeModel("small", { think: false, server: gpu, capacity: 1 }),
        embedding: fakeEmbedding("nomic", { server: api, capacity: 2 }),
      }).describe(),
    ).toEqual([
      "[server] gpu: fake at http://gpu.example, capacity 8 (2 for background work)",
      "[server] api: fake at http://api.example, capacity 4 (1 for background work), 60 requests a minute, 100000 tokens a minute",
      "[model] turn big on gpu: server defaults",
      "[model] background small on gpu: think false, capacity 1",
      "[model] embedding nomic on api: capacity 2",
    ]);
    expect(resolveModels({ turn: fakeModel("big", { server: gpu }), embedding: fakeEmbedding("nomic", { server: gpu }) }).describe()).toContain("[model] embedding nomic on gpu");
  });
});
