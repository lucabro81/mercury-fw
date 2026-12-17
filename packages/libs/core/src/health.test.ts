import { describe, expect, it } from "bun:test";
import { getSelfHealth } from "./health.ts";
import { fakeEmbedding, fakeModel, fakeProvider } from "./model/__fixtures__/fake-models.ts";
import { fakeConversationStore } from "./memory/__fixtures__/fake-conversation-store.ts";
import { fakeVectorIndex } from "./memory/__fixtures__/fake-vector-index.ts";

const up = fakeProvider({ ok: true });
const down = fakeProvider({ ok: false });

describe("getSelfHealth", () => {
  // #379: what answers is the declared store and index, whatever they are; one not declared is `null`.
  it("says whether the conversation store, the vector index and the models answer", async () => {
    const store = fakeConversationStore();
    const index = fakeVectorIndex();
    index.fail = new Error("index down");
    const health = await getSelfHealth({ store, index, models: [fakeModel("m", { provider: up })] });
    expect(health).toMatchObject({ conversationStoreReachable: true, vectorIndexReachable: false, modelsReachable: true });
    expect(health.uptimeSeconds).toBeGreaterThan(0);
    expect(health.memory.rss).toBeGreaterThan(0);
  });

  it("reports null for a store or an index the instance doesn't declare", async () => {
    expect(await getSelfHealth({ models: [fakeModel("m", { provider: down })] })).toMatchObject({
      conversationStoreReachable: null,
      vectorIndexReachable: null,
      modelsReachable: false,
    });
  });

  // #456: the models are reached through their providers, each on its own server.
  it("the models answer only when every declared one does, whatever its provider", async () => {
    const turn = fakeModel("big", { provider: up });
    expect((await getSelfHealth({ models: [turn, fakeEmbedding("nomic", { provider: up })] })).modelsReachable).toBe(true);
    expect((await getSelfHealth({ models: [turn, fakeEmbedding("nomic", { provider: down })] })).modelsReachable).toBe(false);
  });

  it("a model's health check that throws counts as not answering", async () => {
    const throwing = { ...fakeProvider(), health: async () => Promise.reject(new Error("boom")) };
    expect((await getSelfHealth({ models: [fakeModel("m", { provider: throwing })] })).modelsReachable).toBe(false);
  });

  it("counts a store's health check that throws as unreachable", async () => {
    const store = fakeConversationStore();
    store.health = async () => {
      throw new Error("boom");
    };
    expect((await getSelfHealth({ store, models: [fakeModel("m", { provider: up })] })).conversationStoreReachable).toBe(false);
  });
});
