/**
 * The real conversation the harness opens: Mercury made of what the suite
 * composes and nothing else, each turn sent as the
 * operator on the terminal's channel (no person to identify, no session
 * captured to memory), its steps collected as `/dump` writes them. The model
 * is the run's entry from models.ts, as its server declared it;
 * everything else comes from the environment, as for any app.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { composeMercury, defineMercuryConfig, OPERATOR_PRINCIPAL } from "@mercury-fw/core";
import type { MercuryEmbeddingHandle, ModelServer } from "@mercury-fw/plugin-types";
import { watchBuild } from "./build-watch.ts";
import type { Composition } from "./contract.ts";
import type { Conversation } from "./harness.ts";
import type { ModelEntry } from "./models.ts";

/**
 * `embedding` on `server` when it's declared on that same one, its cap within
 * that server's capacity: the suite and the models file each declare their
 * own, and the core takes a machine declared twice for a mistake.
 */
function sharingServer(embedding: MercuryEmbeddingHandle, server: ModelServer): MercuryEmbeddingHandle {
  if (embedding.server.provider !== server.provider || embedding.server.endpoint !== server.endpoint) return embedding;
  return { ...embedding, server, capacity: Math.min(embedding.capacity, server.capacity) };
}

/** Opens a conversation with Mercury made of `composition` on `model`;
 * throws when one of its plugins didn't load. The core reads its data
 * folder's path from the environment when it's composed, so this sets it
 * first (inside `dir`, gone with it): conversations are opened one at a time. */
export async function openMercuryConversation(composition: Composition, dir: string, model: ModelEntry): Promise<Conversation> {
  process.env.MERCURY_DATA_PATH = join(dir, ".mercury");
  const { plugins, conversation, embedding, vectorIndex, conversationStore } = composition;
  // The profile has to name the very plugin the config lists, so the
  // conversation's is watched once and used in both places.
  const keeper = conversation === undefined ? undefined : watchBuild(conversation);
  const watched = [...plugins.map(watchBuild), ...(keeper === undefined ? [] : [keeper])];
  const app = await composeMercury(
    defineMercuryConfig({
      plugins: watched.map((w) => w.plugin),
      models: { turn: model.handle, ...(embedding === undefined ? {} : { embedding: sharingServer(embedding, model.handle.server) }) },
      ...(vectorIndex === undefined ? {} : { vectorIndex }),
      ...(conversationStore === undefined ? {} : { conversationStore }),
      ...(keeper === undefined ? {} : { context: { profiles: { default: { layers: [], budget: { maxChars: 0 }, conversation: keeper.plugin } } } }),
    }),
  );
  const failure = watched.map((w) => w.failure()).find((f) => f !== undefined);
  if (failure !== undefined) throw new Error(failure);
  const sessionKey = `model-bench:${randomUUID()}`;
  return {
    send: async (text) => {
      const steps: unknown[] = [];
      let reply = "";
      await app.handleTurn(
        { channel: "terminal", multiUser: false, text, sessionKey, principal: OPERATOR_PRINCIPAL, logPrefix: "[model-bench] " },
        {
          onToolStart: () => {},
          // Taking the stream (and dropping it) is what turns on the core's
          // stall watchdog: a model that stops sending fails the turn instead
          // of holding the batch forever.
          onTextChunk: () => {},
          onReasoningChunk: () => {},
          onStep: (step) => void steps.push(step),
          finalize: async (finalText) => {
            reply = finalText;
          },
          dispose: () => {},
        },
      );
      return { steps, text: reply };
    },
    close: async () => {},
  };
}
