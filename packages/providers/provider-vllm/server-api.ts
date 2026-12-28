/**
 * What the provider asks a vLLM server besides the models' answers: the
 * models it serves, with their context window and where their weights come
 * from (`/v1/models`), and whether it can answer.
 */

/** Where a vLLM server is, and the key it was started with, when it has one. */
export type VllmAddress = { endpoint: string; apiKey: string | undefined };

/** A model as `/v1/models` lists it: the name it's served with, where its weights come from, its base model's name for an adapter, and its context window, which an adapter doesn't carry. */
type ModelCard = { id: string; root?: string | null; parent?: string | null; max_model_len?: number | null };

/** Asks the server's `/v1/models`, with its key. */
const askModels = ({ endpoint, apiKey }: VllmAddress): Promise<Response> =>
  fetch(`${endpoint}/v1/models`, apiKey === undefined ? {} : { headers: { authorization: `Bearer ${apiKey}` } });

/** The models in the server's answer; none when it isn't vLLM's. */
const cardsIn = async (response: Response): Promise<ModelCard[] | undefined> =>
  ((await response.json().catch(() => undefined)) as { data?: ModelCard[] } | undefined)?.data;

/** The models the server lists. Throws, naming the server, when it doesn't answer, refuses, or isn't a vLLM server. */
async function listModels(server: VllmAddress): Promise<ModelCard[]> {
  let response: Response;
  try {
    response = await askModels(server);
  } catch (err) {
    throw new Error(`${server.endpoint} didn't answer: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (response.status === 401) throw new Error(`${server.endpoint} refused the key (/v1/models answered 401)`);
  if (!response.ok) throw new Error(`${server.endpoint} didn't list its models (/v1/models answered ${response.status})`);
  const cards = await cardsIn(response);
  if (cards === undefined) throw new Error(`${server.endpoint} doesn't answer as a vLLM server: /v1/models isn't JSON with its models`);
  return cards;
}

/** The base model of `card` among `cards`, for an adapter; none for a base model. */
const baseOf = (card: ModelCard, cards: ModelCard[]): ModelCard | undefined => cards.find((c) => c.id === card.parent);

/**
 * Whether the server can answer: its models are listed with this key, and
 * `/health` doesn't say its engine is dead (503), which the list, answered
 * without the engine, wouldn't show. Any other answer of `/health`, or none,
 * counts for nothing: a proxy in front may pass `/v1` only. Never throws.
 */
export async function healthy(server: VllmAddress): Promise<boolean> {
  const [models, engine] = await Promise.all([listModels(server).catch(() => undefined), fetch(`${server.endpoint}/health`).catch(() => undefined)]);
  return models !== undefined && engine?.status !== 503;
}

/** The context window `model` is served with, an adapter's being its base model's; `null` when the server doesn't list it or doesn't say. */
export async function contextWindowOf(server: VllmAddress, model: string): Promise<number | null> {
  const cards = await listModels(server);
  const card = cards.find((c) => c.id === model);
  if (card === undefined) return null;
  return card.max_model_len ?? baseOf(card, cards)?.max_model_len ?? null;
}

/** Where the weights behind `model` come from, an adapter's with the base model's it's on. Throws, saying what the server has, when it doesn't serve it. */
export async function weightsOf(server: VllmAddress, model: string): Promise<string | undefined> {
  const cards = await listModels(server);
  const card = cards.find((c) => c.id === model);
  if (card === undefined) throw new Error(`${server.endpoint} has no ${model} (it has: ${cards.map((c) => c.id).join(", ")})`);
  const base = baseOf(card, cards)?.root;
  return [card.root, base].filter((root) => typeof root === "string").join(" on ") || undefined;
}
