/**
 * Tests for a model's generation settings (#355) as Ollama takes them: what
 * isn't set must not reach Ollama at all, so the model's own values (its
 * Modelfile) apply.
 */
import { describe, expect, test } from "bun:test";
import { ollamaSettings } from "./settings.ts";

describe("ollamaSettings", () => {
  test("no section: think on, no options at all", () => {
    expect(ollamaSettings(undefined)).toEqual({ think: true });
    expect(Object.keys(ollamaSettings(undefined))).toEqual(["think"]);
  });

  test("entries left undefined (empty variables) send nothing to Ollama", () => {
    const settings = ollamaSettings({ think: undefined, temperature: undefined, topP: undefined, topK: undefined });
    expect(settings).toEqual({ think: true });
    expect(Object.keys(settings)).toEqual(["think"]);
  });

  test("think false", () => {
    expect(ollamaSettings({ think: false })).toEqual({ think: false });
  });

  test("each entry alone, under Ollama's own option name", () => {
    expect(ollamaSettings({ temperature: 0.2 })).toEqual({ think: true, options: { temperature: 0.2 } });
    expect(ollamaSettings({ topP: 0.8 })).toEqual({ think: true, options: { top_p: 0.8 } });
    expect(ollamaSettings({ topK: 20 })).toEqual({ think: true, options: { top_k: 20 } });
  });

  test("only the entries set reach the options, never an undefined key", () => {
    const settings = ollamaSettings({ temperature: 0.2, topP: undefined, topK: 20 });
    expect(settings).toEqual({ think: true, options: { temperature: 0.2, top_k: 20 } });
    expect(Object.keys(settings.options ?? {})).toEqual(["temperature", "top_k"]);
  });

  test("all together", () => {
    expect(ollamaSettings({ think: false, temperature: 0, topP: 1, topK: 1 })).toEqual({
      think: false,
      options: { temperature: 0, top_p: 1, top_k: 1 },
    });
  });
});
