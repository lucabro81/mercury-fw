/**
 * The real conversation the harness opens: Mercury made of what the suite
 * composes and nothing else, each turn sent as the
 * operator on the terminal's channel (no person to identify, no session
 * captured to memory), its steps collected as `/dump` writes them. The model
 * and its settings are the run's entry from models.yaml; everything else
 * comes from the environment, as for any app.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { composeMercury, defineMercuryConfig, ollamaModel, OPERATOR_PRINCIPAL } from "@mercury-fw/core";
import { watchBuild } from "./build-watch.ts";
import type { Composition } from "./contract.ts";
import type { Conversation } from "./harness.ts";
import type { ModelEntry } from "./models.ts";

/** Opens a conversation with Mercury made of `composition` on `model`;
 * throws when one of its plugins didn't load. The core reads its data
 * folder's path and its Ollama's address from the environment when it's
 * composed, so this sets them first (the data folder inside `dir`, gone with
 * it): conversations are opened one at a time. */
export async function openMercuryConversation(composition: Composition, dir: string, model: ModelEntry): Promise<Conversation> {
  process.env.MERCURY_DATA_PATH = join(dir, ".mercury");
  process.env.OLLAMA_HOST = model.host;
  const { plugins, conversation, embedding, vectorIndex, conversationStore } = composition;
  // The profile has to name the very plugin the config lists, so the
  // conversation's is watched once and used in both places.
  const keeper = conversation === undefined ? undefined : watchBuild(conversation);
  const watched = [...plugins.map(watchBuild), ...(keeper === undefined ? [] : [keeper])];
  const app = await composeMercury(
    defineMercuryConfig({
      plugins: watched.map((w) => w.plugin),
      models: { turn: ollamaModel(model.model, model.settings), ...(embedding === undefined ? {} : { embedding }) },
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
