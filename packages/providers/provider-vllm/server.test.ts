/**
 * Tests for a vLLM server as an app declares it: its address and its key,
 * what reaches the server for a call (a fake one records it), what comes back
 * from it, and what the core asks of it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { APICallError, embedMany, generateText, jsonSchema, Output, stepCountIs, streamText, tool, type LanguageModel } from "ai";
import { fakeVllm, type FakeVllm } from "./__fixtures__/fake-vllm.ts";
import { vllm, type VllmModelOptions } from "./server.ts";

const VARIABLES = ["VLLM_HOST", "VLLM_API_KEY"] as const;
let saved: Record<string, string | undefined>;
let fake: FakeVllm;
beforeEach(() => {
  saved = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));
  for (const name of VARIABLES) delete process.env[name];
  fake = fakeVllm();
});
afterEach(() => {
  for (const name of VARIABLES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  fake.stop();
});

const usage = { prompt_tokens: 11, completion_tokens: 5, total_tokens: 16 };

/** A whole chat answer with `message`, as vLLM sends one. */
const answer = (message: object, finish = "stop") => ({
  json: { id: "c1", object: "chat.completion", created: 1, model: "qwen", choices: [{ index: 0, message: { role: "assistant", content: null, ...message }, finish_reason: finish }], usage },
});

/** A streamed chat answer made of `deltas`, closed by vLLM's usage chunk, which has no choice. */
const stream = (deltas: object[], finish = "stop") => ({
  chunks: [
    ...deltas.map((delta) => ({ id: "c1", object: "chat.completion.chunk", created: 1, model: "qwen", choices: [{ index: 0, delta, finish_reason: null }] })),
    { id: "c1", object: "chat.completion.chunk", created: 1, model: "qwen", choices: [{ index: 0, delta: {}, finish_reason: finish }] },
    { id: "c1", object: "chat.completion.chunk", created: 1, model: "qwen", choices: [], usage },
  ],
});

/** The model `qwen` on the fake server, built as the core builds it. */
function qwen(options?: VllmModelOptions): LanguageModel {
  const handle = vllm({ name: "gpu", host: fake.url }).model("qwen", options);
  return handle.server.languageModel(handle);
}

/** The body the chat route was last asked with. */
const lastBody = () => fake.asked.filter((a) => a.path === "/v1/chat/completions").at(-1)!.body!;

describe("vllm", () => {
  test("a frozen server on its host, one request at a time when nothing else is said, no per-minute limits", () => {
    const server = vllm({ name: "gpu", host: "http://gpu.example:8000" });
    expect(server).toMatchObject({ provider: "vllm", name: "gpu", endpoint: "http://gpu.example:8000", capacity: 1, backgroundSlots: 1 });
    expect(server.limits).toBeUndefined();
    expect(Object.isFrozen(server)).toBe(true);
    expect(vllm({ name: "gpu", host: "http://gpu.example:8000", capacity: 8, backgroundSlots: 2 })).toMatchObject({ capacity: 8, backgroundSlots: 2 });
  });

  test("the /v1 people copy along with the address is dropped, only at its end", () => {
    const endpoint = (host: string) => vllm({ name: "gpu", host }).endpoint;
    expect(endpoint("http://gpu.example:8000/v1")).toBe("http://gpu.example:8000");
    expect(endpoint("http://gpu.example:8000/v1/")).toBe("http://gpu.example:8000");
    expect(endpoint("https://pods.example/v1/abc")).toBe("https://pods.example/v1/abc");
  });

  test("VLLM_HOST when it names no host; neither stops the start", () => {
    process.env.VLLM_HOST = "http://from-env.example:8000/v1";
    expect(vllm({ name: "gpu" }).endpoint).toBe("http://from-env.example:8000");
    delete process.env.VLLM_HOST;
    expect(() => vllm({ name: "gpu" })).toThrow('vllm("gpu") needs the vLLM server\'s address: pass host, or set VLLM_HOST');
  });

  test("a wrong declaration names the server and the model", () => {
    expect(() => vllm({ name: "", host: fake.url })).toThrow("vllm needs a name for the server");
    expect(() => vllm({ name: "gpu", host: fake.url }).model("qwen", { topP: 2 })).toThrow('vllm("gpu").model("qwen"): model.topP must be');
  });
});

describe("the key", () => {
  /** The `authorization` header a health check of `server` sends to `/v1`. */
  const sent = async (server: ReturnType<typeof vllm>) => {
    fake.asked.length = 0;
    await server.health();
    return fake.asked.find((a) => a.path === "/v1/models")!.authorization;
  };

  test("the one given goes with every request to /v1", async () => {
    const server = vllm({ name: "gpu", host: fake.url, apiKey: "own-key" });
    expect(await sent(server)).toBe("Bearer own-key");
    fake.answers.push(answer({ content: "ok" }));
    await generateText({ model: server.languageModel(server.model("qwen")), prompt: "hi" });
    expect(fake.asked.at(-1)!.authorization).toBe("Bearer own-key");
    await embedMany({ model: server.embeddingModel(server.embedding("e")), values: ["a"] });
    expect(fake.asked.at(-1)).toMatchObject({ path: "/v1/embeddings", authorization: "Bearer own-key" });
  });

  test("none, or an empty one, sends no header: a server started without a key", async () => {
    expect(await sent(vllm({ name: "gpu", host: fake.url }))).toBeNull();
    expect(await sent(vllm({ name: "gpu", host: fake.url, apiKey: " " }))).toBeNull();
  });

  test("VLLM_API_KEY goes with VLLM_HOST", async () => {
    process.env.VLLM_HOST = fake.url;
    process.env.VLLM_API_KEY = "env-key";
    expect(await sent(vllm({ name: "gpu" }))).toBe("Bearer env-key");
    expect(await sent(vllm({ name: "gpu", apiKey: "own-key" }))).toBe("Bearer own-key");
  });

  // The key of one server must never reach another that only has its address in the config.
  test("a server with its own host never gets VLLM_API_KEY", async () => {
    process.env.VLLM_HOST = "http://elsewhere.example:8000";
    process.env.VLLM_API_KEY = "env-key";
    expect(await sent(vllm({ name: "gpu", host: fake.url }))).toBeNull();
    expect(vllm({ name: "gpu", host: fake.url }).openAICompatible?.(vllm({ name: "gpu", host: fake.url }).model("m")).apiKey).toBe("none");
  });

  test("it isn't on the server the core logs and traces, nor in the error of a refused call", async () => {
    fake.stop();
    fake = fakeVllm("right-key");
    const server = vllm({ name: "gpu", host: fake.url, apiKey: "wrong-key" });
    const handle = server.model("qwen");
    expect(JSON.stringify(server) + server.describe(handle)).not.toContain("wrong-key");
    const failed = await generateText({ model: server.languageModel(handle), prompt: "hi" }).then(() => undefined, (err: unknown) => err);
    expect(APICallError.isInstance(failed) && failed.statusCode).toBe(401);
    expect(Bun.inspect(failed, { depth: 10 })).not.toContain("wrong-key");
  });
});

describe("what a call sends", () => {
  test("think, always said, on unless the model says false; settings left out aren't sent", async () => {
    fake.answers.push(answer({ content: "ok" }), answer({ content: "ok" }));
    await generateText({ model: qwen(), prompt: "hi" });
    expect(lastBody()).toMatchObject({ model: "qwen", chat_template_kwargs: { enable_thinking: true } });
    for (const left of ["temperature", "top_p", "top_k", "reasoning_effort"]) expect(Object.keys(lastBody())).not.toContain(left);
    await generateText({ model: qwen({ think: false }), prompt: "hi" });
    expect(lastBody().chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  test("the settings under vLLM's names, top_k included, on whole and streamed calls alike", async () => {
    const settings = { temperature: 0, topP: 0.8, topK: 20 };
    fake.answers.push(answer({ content: "ok" }), stream([{ content: "ok" }]));
    const { warnings } = await generateText({ model: qwen(settings), prompt: "hi" });
    expect(lastBody()).toMatchObject({ temperature: 0, top_p: 0.8, top_k: 20 });
    // The SDK's own topK would only leave a warning.
    expect(warnings ?? []).toEqual([]);
    await streamText({ model: qwen(settings), prompt: "hi" }).text;
    expect(lastBody()).toMatchObject({ stream: true, temperature: 0, top_p: 0.8, top_k: 20, chat_template_kwargs: { enable_thinking: true } });
  });

  test("a call's own temperature goes over the model's", async () => {
    fake.answers.push(answer({ content: "ok" }));
    await generateText({ model: qwen({ temperature: 0.8, topP: 0.9 }), temperature: 0, prompt: "hi" });
    expect(lastBody()).toMatchObject({ temperature: 0, top_p: 0.9 });
  });

  test("what a call says for vLLM itself goes over the model's, and next to it", async () => {
    fake.answers.push(answer({ content: "ok" }), answer({ content: "ok" }));
    const providerOptions = { vllm: { top_k: 5, chat_template_kwargs: { custom: "x" } } };
    await generateText({ model: qwen({ topK: 20 }), prompt: "hi", providerOptions });
    expect(lastBody()).toMatchObject({ top_k: 5, chat_template_kwargs: { enable_thinking: true, custom: "x" } });
    await generateText({ model: qwen(), prompt: "hi", providerOptions });
    expect(lastBody().top_k).toBe(5);
  });

  test("a schema goes with the call, for vLLM to hold the answer to it", async () => {
    fake.answers.push(answer({ content: '{"city":"Rome"}' }));
    const schema = jsonSchema<{ city: string }>({ type: "object", properties: { city: { type: "string" } }, required: ["city"], additionalProperties: false });
    const { output } = await generateText({ model: qwen(), prompt: "where?", output: Output.object({ schema }) });
    expect(output).toEqual({ city: "Rome" });
    expect(lastBody().response_format).toMatchObject({ type: "json_schema", json_schema: { schema: { required: ["city"] } } });
  });
});

describe("what comes back", () => {
  test("a streamed answer: the reasoning apart from the text, and the tokens it took", async () => {
    fake.answers.push(stream([{ role: "assistant", content: "" }, { reasoning: "Let me " }, { reasoning: "see." }, { content: "Two " }, { content: "issues." }]));
    const result = streamText({ model: qwen(), prompt: "how many?" });
    expect(await result.text).toBe("Two issues.");
    expect(await result.reasoningText).toBe("Let me see.");
    expect(await result.usage).toMatchObject({ inputTokens: 11, outputTokens: 5 });
    // Without it vLLM leaves the count out of a stream.
    expect(lastBody().stream_options).toEqual({ include_usage: true });
  });

  test("a tool call runs, and the next step sends its result back with the reasoning before it", async () => {
    const call = { id: "call_1", type: "function", index: 0, function: { name: "count", arguments: '{"project":"KAN"}' } };
    fake.answers.push(stream([{ reasoning: "I need the count." }, { tool_calls: [call] }], "tool_calls"), stream([{ content: "Two." }]));
    const count = tool({
      description: "Counts",
      inputSchema: jsonSchema<{ project: string }>({ type: "object", properties: { project: { type: "string" } }, required: ["project"] }),
      execute: async ({ project }) => `${project}: 2`,
    });
    const result = streamText({ model: qwen(), prompt: "how many?", tools: { count }, stopWhen: stepCountIs(3) });
    expect(await result.text).toBe("Two.");
    const messages = lastBody().messages as Array<Record<string, unknown>>;
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "tool"]);
    expect(messages[1]).toMatchObject({ reasoning_content: "I need the count.", tool_calls: [{ id: "call_1", function: { name: "count", arguments: '{"project":"KAN"}' } }] });
    expect(messages[2]).toMatchObject({ tool_call_id: "call_1", content: "KAN: 2" });
  });

  // The core pauses a server's background work on the SDK's own error and its headers (#458): any other error passes for a failed request.
  test("a 429 is the SDK's error, with the wait it asks for", async () => {
    fake.answers.push({ response: () => Response.json({ error: { message: "slow down", type: "RateLimit", code: 429 } }, { status: 429, headers: { "retry-after": "7" } }) });
    const failed = await generateText({ model: qwen(), prompt: "hi", maxRetries: 0 }).then(() => undefined, (err: unknown) => err);
    if (!APICallError.isInstance(failed)) throw new Error(`not the SDK's error: ${String(failed)}`);
    expect(failed.statusCode).toBe(429);
    expect(failed.responseHeaders?.["retry-after"]).toBe("7");
    expect(failed.message).toBe("slow down");
  });

  test("embeddings, with the model's name and the tokens", async () => {
    const server = vllm({ name: "gpu", host: fake.url });
    const { embeddings, usage: spent } = await embedMany({ model: server.embeddingModel(server.embedding("bge")), values: ["a", "b"] });
    expect(embeddings).toEqual([[0, 0.5], [1, 0.5]]);
    expect(spent.tokens).toBe(7);
    expect(fake.asked.at(-1)!.body).toMatchObject({ model: "bge", input: ["a", "b"] });
  });
});

describe("what the core asks the server", () => {
  const server = () => vllm({ name: "gpu", host: fake.url });

  test("health: the models answer and the engine is up", async () => {
    expect(await server().health()).toEqual({ ok: true });
    expect(fake.asked.map((a) => a.path).sort()).toEqual(["/health", "/v1/models"]);
  });

  test("health: not ok with the engine dead (503), though the models are still listed", async () => {
    fake.healthStatus = 503;
    expect(await server().health()).toEqual({ ok: false });
  });

  test("health: a proxy that shows /v1 only still counts as up", async () => {
    fake.healthStatus = 404;
    expect(await server().health()).toEqual({ ok: true });
  });

  test("health: not ok with a wrong key, nor with nothing there, and never a throw", async () => {
    const down = server();
    fake.stop();
    expect(await down.health()).toEqual({ ok: false });
    fake = fakeVllm("right-key");
    expect(await vllm({ name: "gpu", host: fake.url, apiKey: "wrong-key" }).health()).toEqual({ ok: false });
    expect(await vllm({ name: "gpu", host: fake.url, apiKey: "right-key" }).health()).toEqual({ ok: true });
  });

  test("the context window: the model's, an adapter's from its base model, null for a model it hasn't", async () => {
    const gpu = server();
    expect(await gpu.contextWindow?.(gpu.model("qwen"))).toBe(65536);
    expect(await gpu.contextWindow?.(gpu.model("titles"))).toBe(65536);
    expect(await gpu.contextWindow?.(gpu.model("other"))).toBeNull();
  });

  test("details: the weights behind the name, an adapter's with the ones it's on", async () => {
    const gpu = server();
    expect(await gpu.details?.(gpu.model("qwen"))).toEqual({ weights: "Qwen/Qwen3.8-27B-FP8" });
    expect(await gpu.details?.(gpu.model("titles"))).toEqual({ weights: "/adapters/titles on Qwen/Qwen3.8-27B-FP8" });
  });

  test("details: a model it hasn't, a refused key and no server each say what's wrong", async () => {
    const gpu = server();
    await expect(gpu.details?.(gpu.model("other"))).rejects.toThrow(`${fake.url} has no other (it has: qwen, titles)`);
    const url = fake.url;
    fake.stop();
    await expect(gpu.details?.(gpu.model("qwen"))).rejects.toThrow(`${url} didn't answer: `);
    fake = fakeVllm("right-key");
    await expect(vllm({ name: "gpu", host: fake.url }).details?.(gpu.model("qwen"))).rejects.toThrow(`${fake.url} refused the key (/v1/models answered 401)`);
  });

  test("details: weights the server says only in part, or not at all", async () => {
    fake.models = [{ id: "bare" }, { id: "alone", root: "/adapters/alone", parent: "gone" }];
    const gpu = server();
    expect(await gpu.details?.(gpu.model("bare"))).toEqual({});
    expect(await gpu.details?.(gpu.model("alone"))).toEqual({ weights: "/adapters/alone" });
    expect(await gpu.contextWindow?.(gpu.model("alone"))).toBeNull();
  });

  test("something else at the address: the error names it", async () => {
    fake.models = undefined;
    const gpu = server();
    await expect(gpu.contextWindow?.(gpu.model("qwen"))).rejects.toThrow(`${fake.url} doesn't answer as a vLLM server: /v1/models isn't JSON`);
    expect(await gpu.health()).toEqual({ ok: false });
  });

  test("openAICompatible: /v1, the key, or a placeholder without one, and the model's name", () => {
    const gpu = server();
    expect(gpu.openAICompatible?.(gpu.model("qwen"))).toEqual({ baseURL: `${fake.url}/v1`, apiKey: "none", model: "qwen" });
    const keyed = vllm({ name: "gpu", host: fake.url, apiKey: "own-key" });
    expect(keyed.openAICompatible?.(keyed.model("qwen")).apiKey).toBe("own-key");
  });
});
