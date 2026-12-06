/**
 * The real conversation the harness opens: Mercury composed with only the
 * suite's plugins, on the vault it's given, each turn sent as the
 * operator on the terminal's channel (no person to identify, no session
 * captured to memory), its steps collected as `/dump` writes them. The model
 * and its settings are the run's entry from models.yaml; everything else
 * comes from the environment, as for any app.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { composeMercury, defineMercuryConfig, ollamaModel, OPERATOR_PRINCIPAL } from "@mercury-fw/core";
import type { Plugin } from "@mercury-fw/plugin-types";
import { watchBuild } from "./build-watch.ts";
import type { Conversation } from "./harness.ts";
import type { ModelEntry } from "./models.ts";

/** Opens a conversation with Mercury running only `plugins` on `model`;
 * throws when one of them didn't load. The core reads its data folder's path
 * and its Ollama's address from the environment when it's composed, so this
 * sets them first (the data folder inside `vaultPath`, gone with it):
 * conversations are opened one at a time. */
export async function openMercuryConversation(plugins: Plugin[], vaultPath: string, model: ModelEntry): Promise<Conversation> {
  process.env.MERCURY_DATA_PATH = join(vaultPath, ".mercury");
  process.env.OLLAMA_HOST = model.host;
  const watched = plugins.map(watchBuild);
  const app = await composeMercury(defineMercuryConfig({
      plugins: watched.map((w) => w.plugin),
      models: { turn: ollamaModel(model.model, model.settings) },
    }));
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
