/**
 * The models an instance declares (`models` in its config), turned into the
 * models each of the core's roles uses — `turn` (the turns, the compression
 * summary, plugins' guards), `background` (the work no one waits on, the
 * turn's model when left out) and `embedding` (memory found by meaning). A
 * handle comes from a server declared with a provider package (`ollama(...)`
 * from `@mercury-fw/provider-ollama`, …) and carries that server, the only way
 * the core reaches a model. One model per handle: the handle's identity, not
 * its name, is what makes two roles one model.
 */
import type { EmbeddingModel, LanguageModel } from "ai";
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelServer } from "@mercury-fw/plugin-types";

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
  /** The servers the roles run on, each once; the core adds a plugin's own (see `compose.ts`). */
  servers: ModelServer[];
  /** Each role's model name, server and capacity, for the startup event. */
  report: Partial<Record<"turn" | "background" | "embedding", { name: string; server: string; capacity: number }>>;
  /** The startup lines, one per server and one per role. */
  describe: () => string[];
};

/** A server's startup line: where it is and what it limits. */
export function serverLine({ name, provider, endpoint, capacity, backgroundSlots, limits }: ModelServer): string {
  const parts = [
    `capacity ${capacity}${capacity === 1 ? "" : ` (${backgroundSlots} for background work)`}`,
    ...(limits?.requestsPerMinute === undefined ? [] : [`${limits.requestsPerMinute} requests a minute`]),
    ...(limits?.tokensPerMinute === undefined ? [] : [`${limits.tokensPerMinute} tokens a minute`]),
  ];
  return `[server] ${name}: ${provider} at ${endpoint}, ${parts.join(", ")}`;
}

/** Builds each declared handle's model once, through the server it carries. */
export function resolveModels(models: MercuryModels): ResolvedModels {
  const built = new Map<MercuryModelHandle, LanguageModel>();
  const modelFor = (handle: MercuryModelHandle): LanguageModel => {
    let model = built.get(handle);
    if (model === undefined) {
      model = handle.server.languageModel(handle);
      built.set(handle, model);
    }
    return model;
  };
  const backgroundHandle = models.background ?? models.turn;
  const turn = modelFor(models.turn);
  const background = modelFor(backgroundHandle);
  const embedding = models.embedding === undefined ? undefined : models.embedding.server.embeddingModel(models.embedding);

  const handles = [models.turn, backgroundHandle, ...(models.embedding === undefined ? [] : [models.embedding])];
  const servers = [...new Set(handles.map((handle) => handle.server))];

  const entry = (handle: MercuryModelHandle | MercuryEmbeddingHandle) => ({ name: handle.name, server: handle.server.name, capacity: handle.capacity });
  /** A role's line: its model, its server, how it generates, and its own cap when it's below the server's. */
  const line = (role: string, handle: MercuryModelHandle | MercuryEmbeddingHandle) => {
    const said = [
      ...(handle.kind === "language" ? [handle.server.describe(handle)] : []),
      ...(handle.capacity === handle.server.capacity ? [] : [`capacity ${handle.capacity}`]),
    ];
    return `[model] ${role} ${handle.name} on ${handle.server.name}${said.length === 0 ? "" : `: ${said.join(", ")}`}`;
  };

  return {
    turn,
    background,
    ...(embedding === undefined ? {} : { embedding }),
    modelFor,
    servers,
    report: {
      turn: entry(models.turn),
      background: entry(backgroundHandle),
      ...(models.embedding === undefined ? {} : { embedding: entry(models.embedding) }),
    },
    describe: () => [
      ...servers.map(serverLine),
      line("turn", models.turn),
      backgroundHandle === models.turn ? "[model] background: the turn's model" : line("background", backgroundHandle),
      ...(models.embedding === undefined ? [] : [line("embedding", models.embedding)]),
    ],
  };
}
