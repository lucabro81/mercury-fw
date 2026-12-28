/**
 * A model's generation settings (#355) as Ollama takes them: what
 * `server.model(name, settings)` was given (its values usually from the
 * environment, through `envNumber`/`envBoolean`) turned into the settings
 * `ai-sdk-ollama` takes when the model is built, so they apply to every call
 * on it. An entry that isn't set never reaches Ollama, so the model's own
 * values (its Modelfile) apply; `think` stays on unless the config turns it
 * off.
 */
import type { ModelSettings } from "@mercury-fw/plugin-types";

/** What `ai-sdk-ollama` is handed for a model: `think`, and `options` only when one is set. */
export type OllamaModelSettings = {
  think: boolean;
  options?: { temperature?: number; top_p?: number; top_k?: number };
};

/** A model's settings as `ai-sdk-ollama`'s. */
export function ollamaSettings(model: ModelSettings | undefined): OllamaModelSettings {
  const { think, temperature, topP, topK } = model ?? {};
  const options = {
    ...(temperature === undefined ? {} : { temperature }),
    ...(topP === undefined ? {} : { top_p: topP }),
    ...(topK === undefined ? {} : { top_k: topK }),
  };
  return { think: think ?? true, ...(Object.keys(options).length === 0 ? {} : { options }) };
}
