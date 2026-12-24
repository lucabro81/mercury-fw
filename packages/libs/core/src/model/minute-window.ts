/**
 * What a model server spent in the last 60 seconds, against its per-minute
 * limits (`ServerLimits`): the scheduler counts every request and the tokens
 * each answer reports, and asks when there's room again.
 */
import type { ServerLimits } from "@mercury-fw/plugin-types";

/** The window per-minute limits are counted over. */
export const MINUTE_MS = 60_000;

export type MinuteWindow = {
  /** Adds a request started now, or the tokens an answer reported. */
  spend(what: { requests?: number; tokens?: number }): void;
  /** When the oldest entry leaves the window, while a limit is reached; `undefined` when there's room now. */
  fullUntil(): number | undefined;
  /** How many entries it keeps. */
  size(): number;
};

/** A window on `limits`, on the clock `now`; without limits it keeps nothing and is never full. */
export function createMinuteWindow(limits: ServerLimits | undefined, now: () => number): MinuteWindow {
  const { requestsPerMinute = Infinity, tokensPerMinute = Infinity } = limits ?? {};
  /** Oldest first. */
  const spent: Array<{ at: number; requests: number; tokens: number }> = [];
  /** Drops what's a minute old or more. */
  const forget = () => {
    const before = now() - MINUTE_MS;
    while (spent[0] !== undefined && spent[0].at <= before) spent.shift();
  };
  return {
    spend({ requests = 0, tokens = 0 }) {
      if (limits === undefined) return;
      forget();
      spent.push({ at: now(), requests, tokens });
    },
    fullUntil() {
      forget();
      const oldest = spent[0];
      if (oldest === undefined) return undefined;
      const requests = spent.reduce((sum, s) => sum + s.requests, 0);
      const tokens = spent.reduce((sum, s) => sum + s.tokens, 0);
      return requests >= requestsPerMinute || tokens >= tokensPerMinute ? oldest.at + MINUTE_MS : undefined;
    },
    size: () => spent.length,
  };
}
