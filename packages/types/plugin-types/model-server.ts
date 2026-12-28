/**
 * What a provider package declares its servers with: `serverAddress` for
 * where the server is, `declareServer` for the server itself and the models
 * on it. What's the same for every server lives here: its name, its capacity
 * and background slots, a model's own cap and its settings' ranges, checked
 * when the app declares them, so a wrong config stops the start and says
 * which server and which model. What's one engine's own (how its models are
 * built, what it can tell of itself) is the provider package's.
 */
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelServer, ModelSettings } from "./index.ts";

/** What a server's `model` takes besides the name: how the model generates, and its own cap. */
export type ServerModelOptions = ModelSettings & {
  /** How many of the server's requests at once the model may take; the server's capacity when left out. */
  capacity?: number;
};

/** What a server's `embedding` takes besides the name. */
export type ServerEmbeddingOptions = Pick<ServerModelOptions, "capacity">;

/** A server as an app declares it, and the models declared on it. */
export type DeclaredServer = ModelServer & {
  /**
   * A language model on the server: its name there, how it generates (each
   * setting left out isn't sent) and its own cap. Throws on an empty name or a
   * value out of its range, so a wrong config stops the start.
   */
  model(name: string | undefined, options?: ServerModelOptions): MercuryModelHandle;
  /** An embedding model on the server, with its own cap. Throws on an empty name or a cap out of its range. */
  embedding(name: string | undefined, options?: ServerEmbeddingOptions): MercuryEmbeddingHandle;
};

/** What a provider package gives `declareServer`: what the app said of the server, and the engine's own functions. */
export type ServerDeclaration = Pick<ModelServer, "provider" | "name" | "endpoint" | "languageModel" | "embeddingModel" | "health"> &
  Pick<ModelServer, "contextWindow" | "details" | "openAICompatible"> & {
    /** How many requests the server serves at once, every model on it counted; 1 when left out. */
    capacity?: number;
    /** How many of those the work nobody waits on may take at once; 1 when left out. */
    backgroundSlots?: number;
  };

const isBlank = (value: string | undefined): value is undefined => value === undefined || value.trim() === "";

const wholeFromOne = (value: number) => Number.isInteger(value) && value >= 1;

/** The server as its errors call it, `ollama("gb10")`; throws when it has no name. */
function serverLabel(provider: string, name: string): string {
  if (isBlank(name)) {
    throw new Error(`${provider} needs a name for the server: ${provider}({ name: ... }), how the startup lines and the errors call it`);
  }
  return `${provider}(${JSON.stringify(name)})`;
}

/**
 * The address of a server the app named `name`: `host`, or the environment
 * variable `variable` when it gives none, without a trailing slash. Throws
 * when neither is set: which server answers is a deployment's decision, never
 * a default. `engine` is the engine's name as a person reads it (`Ollama`).
 */
export function serverAddress(asked: { provider: string; engine: string; name: string; host: string | undefined; variable: string }): string {
  const label = serverLabel(asked.provider, asked.name);
  const address = asked.host ?? process.env[asked.variable];
  if (isBlank(address)) throw new Error(`${label} needs the ${asked.engine} server's address: pass host, or set ${asked.variable}`);
  return address.trim().replace(/\/+$/, "");
}

/** Throws unless `name`, given to `factory`, has something in it. */
function requireName(factory: string, name: string | undefined): string {
  if (isBlank(name)) throw new Error(`${factory} needs the model's name and got none: is the variable it's read from set?`);
  return name;
}

/** Throws unless `capacity` and `backgroundSlots` work together: whole numbers from 1 up, the slots below a capacity above 1 and 1 with capacity 1. */
function checkSlots(label: string, capacity: number, backgroundSlots: number): void {
  for (const [field, value] of Object.entries({ capacity, backgroundSlots })) {
    if (!wholeFromOne(value)) throw new Error(`${label}: ${field} must be a whole number from 1 up, got ${value}`);
  }
  if (capacity === 1 && backgroundSlots !== 1) throw new Error(`${label}: backgroundSlots must be 1 with capacity 1, got ${backgroundSlots}`);
  if (capacity > 1 && backgroundSlots >= capacity) {
    throw new Error(`${label}: backgroundSlots must be below capacity (${capacity}), got ${backgroundSlots}`);
  }
}

/** A model's own cap checked against its server's capacity, which it is when left out. */
function checkCap(label: string, cap: number | undefined, capacity: number): number {
  if (cap === undefined) return capacity;
  if (!wholeFromOne(cap) || cap > capacity) {
    throw new Error(`${label}: capacity must be a whole number from 1 to the server's (${capacity}), got ${cap}`);
  }
  return cap;
}

/** The settings that are set, frozen; throws, naming the entry, on a value out of its range. */
function checkSettings(label: string, given: ModelSettings): Readonly<ModelSettings> {
  const check = (entry: "temperature" | "topP" | "topK", ok: (value: number) => boolean, expected: string) => {
    const value = given[entry];
    if (value !== undefined && !ok(value)) throw new Error(`${label}: model.${entry} must be ${expected}, got ${value}`);
  };
  check("temperature", (v) => v >= 0, "a number from 0 up");
  check("topP", (v) => v > 0 && v <= 1, "a number above 0 and at most 1");
  check("topK", wholeFromOne, "a whole number from 1 up");
  return Object.freeze(Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as ModelSettings);
}

/** A model's settings as its startup line says them: `think on, temperature 0.2`, or the server's defaults when none is set. */
function describeSettings({ think, temperature, topP, topK }: ModelSettings): string {
  const set = Object.entries({ temperature, top_p: topP, top_k: topK }).flatMap(([name, value]) => (value === undefined ? [] : [`${name} ${value}`]));
  return `think ${(think ?? true) ? "on" : "off"}, ${set.length === 0 ? "server defaults" : set.join(", ")}`;
}

/** Declares a server from what the app said of it and the engine's own functions. Throws on no name, or a capacity and background slots that can't work. */
export function declareServer({ capacity = 1, backgroundSlots = 1, ...declared }: ServerDeclaration): DeclaredServer {
  const label = serverLabel(declared.provider, declared.name);
  checkSlots(label, capacity, backgroundSlots);
  const server: DeclaredServer = Object.freeze({
    ...declared,
    capacity,
    backgroundSlots,
    describe: (handle: MercuryModelHandle) => describeSettings(handle.settings),
    model(name: string | undefined, { capacity: cap, ...settings }: ServerModelOptions = {}): MercuryModelHandle {
      const checked = requireName(`${label}.model`, name);
      const modelLabel = `${label}.model(${JSON.stringify(checked)})`;
      return Object.freeze({
        server,
        kind: "language",
        name: checked,
        settings: checkSettings(modelLabel, settings),
        capacity: checkCap(modelLabel, cap, capacity),
      });
    },
    embedding(name: string | undefined, { capacity: cap }: ServerEmbeddingOptions = {}): MercuryEmbeddingHandle {
      const checked = requireName(`${label}.embedding`, name);
      return Object.freeze({ server, kind: "embedding", name: checked, capacity: checkCap(`${label}.embedding(${JSON.stringify(checked)})`, cap, capacity) });
    },
  });
  return server;
}
