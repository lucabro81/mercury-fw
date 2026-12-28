import { describe, expect, it } from "bun:test";
import { getSelfHealth } from "./health.ts";
import { fakeServer } from "./model/__fixtures__/fake-models.ts";
import { fakeConversationStore } from "./memory/__fixtures__/fake-conversation-store.ts";
import { fakeVectorIndex } from "./memory/__fixtures__/fake-vector-index.ts";

const up = fakeServer({ ok: true });
const down = fakeServer({ ok: false });

describe("getSelfHealth", () => {
  // #379: what answers is the declared store and index, whatever they are; one not declared is `null`.
  it("says whether the conversation store, the vector index and the models answer", async () => {
    const store = fakeConversationStore();
    const index = fakeVectorIndex();
    index.fail = new Error("index down");
    const health = await getSelfHealth({ store, index, servers: [up] });
    expect(health).toMatchObject({ conversationStoreReachable: true, vectorIndexReachable: false, modelsReachable: true });
    expect(health.uptimeSeconds).toBeGreaterThan(0);
    expect(health.memory.rss).toBeGreaterThan(0);
  });

  it("reports null for a store or an index the instance doesn't declare", async () => {
    expect(await getSelfHealth({ servers: [down] })).toMatchObject({
      conversationStoreReachable: null,
      vectorIndexReachable: null,
      modelsReachable: false,
    });
  });

  // #458: a model answers when its server does, so each server is asked once.
  it("the models answer only when every declared server does", async () => {
    expect((await getSelfHealth({ servers: [up, fakeServer({ name: "cpu" })] })).modelsReachable).toBe(true);
    expect((await getSelfHealth({ servers: [up, down] })).modelsReachable).toBe(false);
  });

  it("a server's health check that throws counts as not answering", async () => {
    const throwing = { ...fakeServer(), health: async () => Promise.reject(new Error("boom")) };
    expect((await getSelfHealth({ servers: [throwing] })).modelsReachable).toBe(false);
  });

  it("counts a store's health check that throws as unreachable", async () => {
    const store = fakeConversationStore();
    store.health = async () => {
      throw new Error("boom");
    };
    expect((await getSelfHealth({ store, servers: [up] })).conversationStoreReachable).toBe(false);
  });
});
