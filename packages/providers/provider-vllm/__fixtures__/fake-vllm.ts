/**
 * A vLLM server for the tests: the routes the provider calls, answering in
 * the shapes vLLM 0.35 does and recording what it was asked. A key, when it
 * has one, covers `/v1` only, as vLLM's `--api-key` does.
 */

/** One request the fake got: its path, its `authorization` header and its JSON body. */
export type Asked = { path: string; authorization: string | null; body: Record<string, unknown> | undefined };

export type FakeVllm = {
  url: string;
  asked: Asked[];
  /** The next chat answers, in order: a JSON body, a stream's chunks, or a whole response. */
  answers: Array<{ json: unknown } | { chunks: unknown[] } | { response: () => Response }>;
  /** What `/health` answers, 200 unless a test changes it; `/v1/models` keeps answering. */
  healthStatus: number;
  /** What `/v1/models` lists; `undefined` for a page that isn't vLLM's. */
  models: unknown[] | undefined;
  stop: () => void;
};

/** What `/v1/models` lists: a base model served under a short name, and an adapter on it, which carries no window. */
const MODELS = [
  { id: "qwen", object: "model", owned_by: "vllm", root: "Qwen/Qwen3.8-27B-FP8", parent: null, max_model_len: 65536 },
  { id: "titles", object: "model", owned_by: "vllm", root: "/adapters/titles", parent: "qwen", max_model_len: null },
];

/** Starts a fake vLLM on a free port, asking for `key` when there's one. */
export function fakeVllm(key?: string): FakeVllm {
  const fake: Omit<FakeVllm, "url" | "stop"> = { asked: [], answers: [], healthStatus: 200, models: MODELS };
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      const authorization = request.headers.get("authorization");
      const text = await request.text();
      fake.asked.push({ path: pathname, authorization, body: text === "" ? undefined : (JSON.parse(text) as Record<string, unknown>) });
      if (pathname === "/health") return new Response(null, { status: state.healthStatus });
      if (key !== undefined && authorization !== `Bearer ${key}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
      if (pathname === "/v1/models") return state.models === undefined ? new Response("<html>hello</html>") : Response.json({ object: "list", data: state.models });
      if (pathname === "/v1/embeddings") {
        const input = (fake.asked.at(-1)?.body?.input ?? []) as string[];
        return Response.json({ object: "list", model: "e", data: input.map((_, index) => ({ object: "embedding", index, embedding: [index, 0.5] })), usage: { prompt_tokens: 7, total_tokens: 7 } });
      }
      const answer = fake.answers.shift();
      if (answer === undefined) return Response.json({ error: { message: "no answer left", type: "BadRequestError", code: 400 } }, { status: 400 });
      if ("response" in answer) return answer.response();
      if ("json" in answer) return Response.json(answer.json);
      const lines = [...answer.chunks.map((chunk) => JSON.stringify(chunk)), "[DONE]"].map((line) => `data: ${line}\n\n`);
      return new Response(lines.join(""), { headers: { "content-type": "text/event-stream" } });
    },
  });
  const state: FakeVllm = Object.assign(fake, { url: `http://127.0.0.1:${server.port}`, stop: () => void server.stop(true) });
  return state;
}
