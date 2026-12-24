/** Tests for what a server spent in the last minute (#458), on a clock moved by hand. */
import { describe, expect, test } from "bun:test";
import { createMinuteWindow } from "./minute-window.ts";

/** A window on `limits` and its clock. */
function windowAt(limits: Parameters<typeof createMinuteWindow>[0]) {
  const clock = { time: 1_000_000 };
  return { clock, window: createMinuteWindow(limits, () => clock.time) };
}

describe("createMinuteWindow", () => {
  test("full once the requests or the tokens reach their limit, until the oldest entry leaves", () => {
    for (const [limits, what] of [
      [{ requestsPerMinute: 2 }, { requests: 1 }],
      [{ tokensPerMinute: 20 }, { tokens: 10 }],
    ] as const) {
      const { clock, window } = windowAt(limits);
      window.spend(what);
      expect(window.fullUntil()).toBeUndefined();
      clock.time += 10_000;
      window.spend(what);
      expect(window.fullUntil()).toBe(1_060_000);
      clock.time = 1_059_999;
      expect(window.fullUntil()).toBe(1_060_000);
      clock.time = 1_060_000;
      expect(window.fullUntil()).toBeUndefined();
    }
  });

  // Entries were dropped only when a background step asked for room: on a server used by turns alone
  // they piled up for as long as the agent ran (#458).
  test("forgets what's older than a minute as it goes, with nobody asking for room", () => {
    const { clock, window } = windowAt({ requestsPerMinute: 10 });
    for (let i = 0; i < 1000; i++) {
      window.spend({ requests: 1 });
      clock.time += 30_000;
    }
    expect(window.size()).toBe(2);
  });

  test("a server without limits keeps nothing and is never full", () => {
    const { window } = windowAt(undefined);
    window.spend({ requests: 1, tokens: 1000 });
    expect(window.size()).toBe(0);
    expect(window.fullUntil()).toBeUndefined();
  });
});
