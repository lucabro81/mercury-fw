/**
 * Tests for what the provider asks an Ollama server through its own HTTP API,
 * beside the AI SDK: the context window a model is loaded with (`/api/ps`),
 * whether the server answers (`/api/tags`), and what it says of a model
 * (`/api/show`).
 */
import { describe, expect, it } from "bun:test";
import { loadedContextLength, reachable, showModel } from "./server-api.ts";

/** A fetch answering every request with `body`, recording what it was asked. */
function fakeFetch(body: unknown, init: ResponseInit = {}) {
  const asked: Array<{ url: string; body?: unknown }> = [];
  const fetchFn = (async (url: string, req?: { body?: string }) => {
    asked.push({ url, ...(req?.body === undefined ? {} : { body: JSON.parse(req.body) }) });
    return Response.json(body, init);
  }) as unknown as typeof fetch;
  return { fetchFn, asked };
}

/** A fetch whose request never reaches a server. */
const refused = (async () => {
  throw new Error("connection refused");
}) as unknown as typeof fetch;

describe("loadedContextLength", () => {
  it("the context_length of the matching loaded model, asked on /api/ps", async () => {
    const { fetchFn, asked } = fakeFetch({
      models: [
        { model: "qwen3.5:35b", context_length: 262144 },
        { model: "other:1b", context_length: 4096 },
      ],
    });
    expect(await loadedContextLength("http://example.com:11434", "qwen3.5:35b", fetchFn)).toBe(262144);
    expect(asked).toEqual([{ url: "http://example.com:11434/api/ps" }]);
  });

  it("null when no loaded model matches (nothing loaded yet)", async () => {
    expect(await loadedContextLength("http://example.com", "qwen3.5:35b", fakeFetch({ models: [] }).fetchFn)).toBeNull();
  });
});

describe("reachable", () => {
  it("true when /api/tags answers", async () => {
    const { fetchFn, asked } = fakeFetch({ models: [{ name: "qwen3.8:27b" }] });
    expect(await reachable("http://o:11434", fetchFn)).toBe(true);
    expect(asked).toEqual([{ url: "http://o:11434/api/tags" }]);
  });

  it("false when the server answers an error or doesn't answer at all, never a throw", async () => {
    expect(await reachable("http://o", fakeFetch({}, { status: 500 }).fetchFn)).toBe(false);
    expect(await reachable("http://o", refused)).toBe(false);
  });
});

describe("showModel", () => {
  it("asks /api/show for the model and keeps its quantization and capabilities", async () => {
    const { fetchFn, asked } = fakeFetch({ details: { quantization_level: "Q4_K_M" }, capabilities: ["completion", "tools", "thinking"] });
    expect(await showModel("http://ollama.example:11434", "qwen3.8:27b", fetchFn)).toEqual({
      quantization: "Q4_K_M",
      capabilities: ["completion", "tools", "thinking"],
    });
    expect(asked).toEqual([{ url: "http://ollama.example:11434/api/show", body: { model: "qwen3.8:27b" } }]);
  });

  it("fields Ollama didn't send are left out", async () => {
    expect(await showModel("http://o", "m", fakeFetch({}).fetchFn)).toEqual({});
  });

  it("a server that refuses or answers an error is an error naming the server and the model", async () => {
    await expect(showModel("http://ollama.example:11434", "qwen3.8:27b", fakeFetch("not found", { status: 404 }).fetchFn)).rejects.toThrow(
      "http://ollama.example:11434 has no qwen3.8:27b (/api/show answered 404)",
    );
    await expect(showModel("http://ollama.example:11434", "qwen3.8:27b", refused)).rejects.toThrow(
      "http://ollama.example:11434 didn't answer: connection refused",
    );
  });
});
