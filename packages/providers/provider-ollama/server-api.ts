/**
 * What the provider asks an Ollama server through its own HTTP API, which the
 * AI SDK doesn't reach: the context window a model is loaded with right now
 * (`/api/ps`), whether the server answers (`/api/tags`), and what it says of a
 * model (`/api/show`).
 *
 * The window comes from `/api/ps`, not from the model's architectural maximum
 * in `/api/show`: Ollama can load a model with a smaller window than its
 * architecture allows (`OLLAMA_CONTEXT_LENGTH` on the server, a per-request
 * `num_ctx`), so only what's loaded is what's usable.
 */

/**
 * The context length Ollama has `model` loaded with right now, or `null` when
 * it isn't loaded (before its first use): `/api/ps` lists only loaded models.
 */
export async function loadedContextLength(host: string, model: string, fetchFn: typeof fetch = fetch): Promise<number | null> {
  const response = await fetchFn(`${host}/api/ps`);
  const data = (await response.json()) as { models?: Array<{ model: string; context_length?: number }> };
  return data.models?.find((m) => m.model === model)?.context_length ?? null;
}

/** Whether the server at `host` answers `/api/tags`; `false`, never a throw, when it doesn't. */
export async function reachable(host: string, fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    return (await fetchFn(`${host}/api/tags`)).ok;
  } catch {
    return false;
  }
}

/** What `/api/show` says of `model`: its quantization and capabilities, each left out when not sent. Throws, naming the server and the model, when the server doesn't answer or hasn't the model. */
export async function showModel(
  host: string,
  model: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ quantization?: string; capabilities?: string[] }> {
  let response: Response;
  try {
    response = await fetchFn(`${host}/api/show`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }) });
  } catch (err) {
    throw new Error(`${host} didn't answer: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!response.ok) throw new Error(`${host} has no ${model} (/api/show answered ${response.status})`);
  const data = (await response.json()) as { details?: { quantization_level?: unknown }; capabilities?: unknown };
  const quantization = data.details?.quantization_level;
  const capabilities = Array.isArray(data.capabilities) ? data.capabilities.filter((c): c is string => typeof c === "string") : undefined;
  return {
    ...(typeof quantization === "string" ? { quantization } : {}),
    ...(capabilities === undefined ? {} : { capabilities }),
  };
}
