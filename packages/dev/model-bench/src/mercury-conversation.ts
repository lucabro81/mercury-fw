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
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelServer, Plugin } from "@mercury-fw/plugin-types";
import { watchBuild } from "./build-watch.ts";
import type { Composition } from "./contract.ts";
import type { Conversation } from "./harness.ts";
import type { ModelEntry } from "./models.ts";

/**
 * Fits a suite's model handles next to the model under test: the suite and the
 * models file each declare their own servers, and neither knows the other's,
 * while the core refuses one server declared twice and two with one name. A
 * handle on the machine `server` is on moves to `server`, its cap within that
 * capacity; a server elsewhere with `server`'s name gets one of its own. The
 * same handle in gives the same one out: the core keeps a model per handle.
 */
function besideServer(server: ModelServer) {
  const fitted = new Map<MercuryModelHandle | MercuryEmbeddingHandle, MercuryModelHandle | MercuryEmbeddingHandle>();
  const renamed = new Map<ModelServer, ModelServer>();
  const rename = (other: ModelServer): ModelServer => {
    const known = renamed.get(other) ?? { ...other, name: `${other.name} (the suite's)` };
    renamed.set(other, known);
    return known;
  };
  return <H extends MercuryModelHandle | MercuryEmbeddingHandle>(handle: H): H => {
    let fit = fitted.get(handle) as H | undefined;
    if (fit === undefined) {
      const own = handle.server;
      if (own === server) fit = handle;
      else if (own.provider === server.provider && own.endpoint === server.endpoint) fit = { ...handle, server, capacity: Math.min(handle.capacity, server.capacity) };
      else fit = own.name === server.name ? { ...handle, server: rename(own) } : handle;
      fitted.set(handle, fit);
    }
    return fit;
  };
}

/** `plugin` asking the core for its own models through `fit`. */
function fittingModels(plugin: Plugin, fit: ReturnType<typeof besideServer>): Plugin {
  const { build } = plugin;
  if (build === undefined) return plugin;
  return { ...plugin, build: (ctx) => build(ctx.modelFor === undefined ? ctx : { ...ctx, modelFor: (handle) => ctx.modelFor!(fit(handle)) }) };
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
  const fit = besideServer(model.handle.server);
  const watch = (plugin: Plugin) => watchBuild(fittingModels(plugin, fit));
  const keeper = conversation === undefined ? undefined : watch(conversation);
  const watched = [...plugins.map(watch), ...(keeper === undefined ? [] : [keeper])];
  const app = await composeMercury(
    defineMercuryConfig({
      plugins: watched.map((w) => w.plugin),
      models: { turn: model.handle, ...(embedding === undefined ? {} : { embedding: fit(embedding) }) },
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
