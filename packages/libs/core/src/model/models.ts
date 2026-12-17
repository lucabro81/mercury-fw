/**
 * The models an instance declares (`models` in its config), turned into the
 * models each of the core's roles uses — `turn` (the turns, the compression
 * summary, plugins' guards), `background` (the work no one waits on, the
 * turn's model when left out) and `embedding` (memory found by meaning). A
 * handle comes from a provider package (`ollamaModel` from
 * `@mercury-fw/provider-ollama`, …) and carries its provider, the only way
 * the core reaches a model. One model per handle: the handle's identity, not
 * its name, is what makes two roles one model.
 */
import type { EmbeddingModel, LanguageModel } from "ai";
import type { MercuryEmbeddingHandle, MercuryModelHandle } from "@mercury-fw/plugin-types";

/** The models an instance declares, by the role the core gives each. */
export type MercuryModels = {
  /** The model the turns run on; also the compression summary and plugins' guards. */
  turn: MercuryModelHandle;
  /** The model for the work no one waits on (titles, memory captures, the nightly review); the turn's when left out. */
  background?: MercuryModelHandle;
  /** The model memory found by meaning is embedded with; needed with a vector index. */
  embedding?: MercuryEmbeddingHandle;
};

/** What `resolveModels` gives: the model of each role, and the model of any other handle. */
export type ResolvedModels = {
  turn: LanguageModel;
  background: LanguageModel;
  embedding?: EmbeddingModel;
  /** The model of `handle`: a role's own when it's one of theirs, built on first ask otherwise. */
  modelFor: (handle: MercuryModelHandle) => LanguageModel;
  /** Each role's model name and capacity, for the startup event. */
  report: Partial<Record<"turn" | "background" | "embedding", { name: string; capacity: number }>>;
  /** The startup lines, one per role. */
  describe: () => string[];
};

/** Builds each declared handle's model once, through the provider it carries. */
export function resolveModels(models: MercuryModels): ResolvedModels {
  const built = new Map<MercuryModelHandle, LanguageModel>();
  const modelFor = (handle: MercuryModelHandle): LanguageModel => {
    let model = built.get(handle);
    if (model === undefined) {
      model = handle.provider.language(handle);
      built.set(handle, model);
    }
    return model;
  };
  const backgroundHandle = models.background ?? models.turn;
  const turn = modelFor(models.turn);
  const background = modelFor(backgroundHandle);
  const embedding = models.embedding === undefined ? undefined : models.embedding.provider.embedding(models.embedding);

  const entry = (handle: { name: string; capacity: number }) => ({ name: handle.name, capacity: handle.capacity });
  const line = (role: string, handle: MercuryModelHandle) => `[model] ${role} ${handle.provider.describe(handle)}, capacity ${handle.capacity}`;

  return {
    turn,
    background,
    ...(embedding === undefined ? {} : { embedding }),
    modelFor,
    report: {
      turn: entry(models.turn),
      background: entry(backgroundHandle),
      ...(models.embedding === undefined ? {} : { embedding: entry(models.embedding) }),
    },
    describe: () => [
      line("turn", models.turn),
      backgroundHandle === models.turn ? "[model] background: the turn's model" : line("background", backgroundHandle),
      ...(models.embedding === undefined
        ? []
        : [`[model] embedding ${models.embedding.name} on ${models.embedding.provider.name}: capacity ${models.embedding.capacity}`]),
    ],
  };
}
