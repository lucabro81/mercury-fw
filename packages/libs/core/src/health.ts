/**
 * Mercury's own health and its dependencies' reachability, for the HTTP
 * surface's `/health`: the process (uptime, memory), the declared
 * conversation store and vector index, and the declared models, each asked
 * through its provider. No Docker socket access, so it's not
 * `docker compose ps`.
 */
import type { ConversationStore, VectorIndex } from "@mercury-fw/channel-types";
import type { MercuryEmbeddingHandle, MercuryModelHandle } from "@mercury-fw/plugin-types";

export type SelfHealth = {
  uptimeSeconds: number;
  memory: { rss: number; heapUsed: number; heapTotal: number };
  /** Whether the declared conversation store answers; `null` without one. */
  conversationStoreReachable: boolean | null;
  /** Whether the declared vector index answers; `null` without one. */
  vectorIndexReachable: boolean | null;
  /** Whether every declared model answers, each through its provider. */
  modelsReachable: boolean;
};

/** Whether `primitive` answers its health check: `null` when there's none, `false` when the check throws. */
async function reachable(primitive: { health: () => Promise<{ ok: boolean }> } | undefined): Promise<boolean | null> {
  if (primitive === undefined) return null;
  try {
    return (await primitive.health()).ok;
  } catch {
    return false;
  }
}

/** Whether every one of `models` answers its provider's health check; one that throws doesn't. */
async function modelsAnswer(models: Array<MercuryModelHandle | MercuryEmbeddingHandle>): Promise<boolean> {
  const answers = await Promise.all(models.map((handle) => handle.provider.health(handle).then((h) => h.ok, () => false)));
  return answers.every(Boolean);
}

/** The process's uptime and memory, and whether the conversation store, the vector index and the declared models answer. */
export async function getSelfHealth(deps: {
  store?: ConversationStore;
  index?: VectorIndex;
  models: Array<MercuryModelHandle | MercuryEmbeddingHandle>;
}): Promise<SelfHealth> {
  const [conversationStoreReachable, vectorIndexReachable, modelsReachable] = await Promise.all([
    reachable(deps.store),
    reachable(deps.index),
    modelsAnswer(deps.models),
  ]);
  const memory = process.memoryUsage();
  return {
    uptimeSeconds: process.uptime(),
    memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal },
    conversationStoreReachable,
    vectorIndexReachable,
    modelsReachable,
  };
}
