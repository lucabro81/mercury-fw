/**
 * The core's queue of model work (#383, #458): one queue per declared server,
 * so the work nobody waits on never takes a server from someone waiting for an
 * answer. Every model on a server counts against the same slots, since what
 * limits it (a GPU, its memory, a key's quota) is shared by them.
 *
 * Two kinds of work:
 * - **turn work**, never held back. A turn counts on the turn model from the
 *   moment the turn runner takes it until its answer is out (`holdTurn`); a
 *   model call made outside a background job (a plugin's own model during a
 *   turn, the embedding of `recall_verbatim`) counts on its model while it runs.
 * - **background work**, run in jobs (`job`) whose every model call is a step
 *   (`call`, or a model wrapped by `languageModel`/`embeddingModel`). A step
 *   starts only when turns and running steps leave a slot of the server's
 *   `capacity` free, no more than `backgroundSlots` steps run at once, its
 *   model is below its own cap, and the server is neither over a per-minute
 *   limit nor paused after a 429; so a server with capacity 1 runs background
 *   work only while nobody is in a turn. Between two steps of a job, a turn
 *   that arrived goes first. Waiting steps start `soon` before `idle`, in the
 *   order they asked within one urgency; one held by its model's cap lets
 *   those behind it pass.
 *
 * A server's per-minute limits are counted over the last 60 seconds: every
 * request when it starts, turns' included, and the tokens its answer reports.
 * After a 429 the background work on that server waits as long as the answer
 * said. The failed call's own retry isn't made here: the AI SDK retries it,
 * and a background step's retry comes back through the queue.
 *
 * Which job a call belongs to travels with the async context
 * (`AsyncLocalStorage`), so code running in a job uses the same wrapped model
 * as any other: background code doesn't change, only the model it's given.
 * `stop` drops the steps still waiting and refuses new ones.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { APICallError, wrapEmbeddingModel, wrapLanguageModel, type EmbeddingModel, type LanguageModel } from "ai";
import type { MercuryEmbeddingHandle, MercuryModelHandle, ModelServer } from "@mercury-fw/plugin-types";
import type { TraceInput } from "../traces/tracer.ts";

/** How soon a job's work should run: `soon` (a correction, the archive's index, a title) goes before `idle` (captures, the nightly review). */
export type Urgency = "soon" | "idle";

/** The background jobs, as the traces name them: a plugin's, as `<plugin>:<name>` (see `PluginRuntimeContext.job`). */
export type BackgroundJobName = `${string}:${string}`;

/** A model the scheduler queues for: a declared handle. */
export type QueuedHandle = MercuryModelHandle | MercuryEmbeddingHandle;

/** What a step waiting for its slot was refused with once the scheduler stopped. */
export class DroppedError extends Error {
  constructor() {
    super("dropped: the background queue stopped before this step could run");
    this.name = "DroppedError";
  }
}

export type Scheduler = {
  /** Makes the queue of `handle`'s server now, so limits that can't make one, or a server declared twice, throw at the start. */
  declare(handle: QueuedHandle): void;
  /** Counts a turn on `handle`'s model until the returned release is called (calling it again does nothing). */
  holdTurn(handle: QueuedHandle): () => void;
  /** Runs `fn` as one background job: its model calls are steps, and one `background.job` event says how it went (none for a job done without a model call). */
  job<T>(meta: { job: BackgroundJobName; urgency: Urgency }, fn: () => Promise<T>): Promise<T>;
  /** Runs one model call on `handle`: a step of the current job, or turn work outside one. */
  call<T>(handle: QueuedHandle, fn: () => Promise<T>): Promise<T>;
  /** `model` with each of its calls going through `call` on `handle`. */
  languageModel(handle: MercuryModelHandle, model: LanguageModel): LanguageModel;
  /** `model` with each of its calls going through `call` on `handle`. */
  embeddingModel(handle: MercuryEmbeddingHandle, model: EmbeddingModel): EmbeddingModel;
  /** `model` for the turns themselves: its calls count in the server's per-minute limits and their 429s pause it, but take no slot, `holdTurn` having taken the turn's. */
  turnModel(handle: MercuryModelHandle, model: LanguageModel): LanguageModel;
  /** Drops the steps still waiting and refuses new ones; running steps and turn work go on. */
  stop(): void;
};

type Waiting = { handle: QueuedHandle; urgency: Urgency; seq: number; start: () => void; drop: () => void };

/** What a server spent at one moment: a request started, or the tokens an answer reported. */
type Spent = { at: number; requests: number; tokens: number };

type Queue = {
  server: ModelServer;
  turns: number;
  running: number;
  /** Turns and running steps by model name: what a model's own cap is checked against. */
  perModel: Map<string, number>;
  waiting: Waiting[];
  /** What was spent in the last minute, oldest first; kept only for a server with per-minute limits. */
  spent: Spent[];
  /** Until when a 429 keeps the background work waiting. */
  pausedUntil: number;
  /** Cancels the wake-up set for when a pause or a per-minute limit ends. */
  cancelWake?: () => void;
};

type JobState = { urgency: Urgency; models: string[]; steps: number; waitedMs: number; dropped: boolean };

/** The window per-minute limits are counted over, and the pause after a 429 that doesn't say how long. */
const MINUTE_MS = 60_000;

const wholeFromOne = (value: number) => Number.isInteger(value) && value >= 1;

/** Throws unless `server`'s capacity, background slots and per-minute limits can make a queue. */
function checkServer(server: ModelServer): void {
  const label = `server ${JSON.stringify(server.name)}`;
  const { capacity, backgroundSlots } = server;
  for (const [field, value] of Object.entries({ capacity, backgroundSlots, ...server.limits })) {
    if (value !== undefined && !wholeFromOne(value)) throw new Error(`${label}: ${field} must be a whole number from 1 up, got ${value}`);
  }
  if (capacity === 1 && backgroundSlots !== 1) {
    throw new Error(`${label}: backgroundSlots must be 1 with capacity 1, got ${backgroundSlots}`);
  }
  if (capacity > 1 && backgroundSlots >= capacity) {
    throw new Error(`${label}: backgroundSlots must be below capacity (${capacity}), got ${backgroundSlots}`);
  }
}

/** Throws unless `handle`'s own cap fits its server's capacity. */
function checkCap({ name, capacity, server }: QueuedHandle): void {
  if (wholeFromOne(capacity) && capacity <= server.capacity) return;
  throw new Error(
    `model ${JSON.stringify(name)} on server ${JSON.stringify(server.name)}: capacity must be a whole number from 1 to the server's (${server.capacity}), got ${capacity}`,
  );
}

/** Throws when `server` has the name of `other`, or is the same server under another name. */
function checkDistinct(server: ModelServer, other: ModelServer): void {
  if (server.name === other.name) {
    throw new Error(`two servers are named ${JSON.stringify(server.name)} (${other.endpoint} and ${server.endpoint}): give each its own name`);
  }
  if (server.provider === other.provider && server.endpoint === other.endpoint) {
    throw new Error(
      `the ${server.provider} server at ${server.endpoint} is declared twice, as ${JSON.stringify(other.name)} and ${JSON.stringify(server.name)}: declare it once and put both models on it`,
    );
  }
}

/** How long a 429 asks to wait, in ms: its `retry-after-ms`, or its `retry-after` (seconds or a date); a minute when it doesn't say. `undefined` for any other failure. */
function waitOf429(err: unknown, now: number): number | undefined {
  if (!APICallError.isInstance(err) || err.statusCode !== 429) return undefined;
  const ms = Number.parseFloat(err.responseHeaders?.["retry-after-ms"] ?? "");
  if (Number.isFinite(ms)) return Math.max(0, ms);
  const after = err.responseHeaders?.["retry-after"]?.trim() ?? "";
  const wait = /^\d+(\.\d+)?$/.test(after) ? Number(after) * 1000 : Date.parse(after) - now;
  return Number.isFinite(wait) ? Math.max(0, wait) : MINUTE_MS;
}

/** The tokens a language model's usage adds up to, 0 for one that reports none. */
function tokensOf(usage: unknown): number {
  const { inputTokens, outputTokens } = (usage ?? {}) as { inputTokens?: { total?: number }; outputTokens?: { total?: number } };
  return (inputTokens?.total ?? 0) + (outputTokens?.total ?? 0);
}

/** Runs `fn` after `ms`; the returned function cancels it. */
function timer(fn: () => void, ms: number): () => void {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
}

/** Builds the instance's scheduler; `now` and `wakeAfter` are its clock, `emit` gets the `background.job` events, `log` the line each job dropped at stop gets. */
export function createScheduler(
  opts: { now?: () => number; wakeAfter?: (fn: () => void, ms: number) => () => void; emit?: (event: TraceInput) => void; log?: (line: string) => void } = {},
): Scheduler {
  const now = opts.now ?? Date.now;
  const wakeAfter = opts.wakeAfter ?? timer;
  const queues = new Map<ModelServer, Queue>();
  const checked = new Set<QueuedHandle>();
  const jobs = new AsyncLocalStorage<JobState>();
  let stopped = false;
  let seq = 0;

  const queueOf = (handle: QueuedHandle): Queue => {
    const { server } = handle;
    let queue = queues.get(server);
    if (queue === undefined) {
      checkServer(server);
      for (const other of queues.keys()) checkDistinct(server, other);
      queue = { server, turns: 0, running: 0, perModel: new Map(), waiting: [], spent: [], pausedUntil: 0 };
      queues.set(server, queue);
    }
    if (!checked.has(handle)) {
      checkCap(handle);
      checked.add(handle);
    }
    return queue;
  };

  const countModel = (queue: Queue, handle: QueuedHandle, by: 1 | -1) =>
    void queue.perModel.set(handle.name, (queue.perModel.get(handle.name) ?? 0) + by);

  /** Adds to what the server spent in the last minute, when it limits it. */
  const spend = (queue: Queue, what: { requests?: number; tokens?: number }) => {
    if (queue.server.limits !== undefined) queue.spent.push({ at: now(), requests: what.requests ?? 0, tokens: what.tokens ?? 0 });
  };

  /** When the server's pause or per-minute limit may let a step through again; `undefined` when neither holds it now. */
  const heldUntil = (queue: Queue): number | undefined => {
    const time = now();
    if (time < queue.pausedUntil) return queue.pausedUntil;
    const { requestsPerMinute = Infinity, tokensPerMinute = Infinity } = queue.server.limits ?? {};
    while (queue.spent[0] !== undefined && queue.spent[0].at <= time - MINUTE_MS) queue.spent.shift();
    const oldest = queue.spent[0];
    if (oldest === undefined) return undefined;
    const requests = queue.spent.reduce((sum, s) => sum + s.requests, 0);
    const tokens = queue.spent.reduce((sum, s) => sum + s.tokens, 0);
    return requests >= requestsPerMinute || tokens >= tokensPerMinute ? oldest.at + MINUTE_MS : undefined;
  };

  /** Starts the waiting steps that fit now, `soon` first; held by the clock alone, it comes back when that ends. */
  const pump = (queue: Queue) => {
    const { capacity, backgroundSlots } = queue.server;
    while (queue.waiting.length > 0 && queue.turns + queue.running < capacity && queue.running < backgroundSlots) {
      const held = heldUntil(queue);
      if (held !== undefined) {
        queue.cancelWake?.();
        queue.cancelWake = wakeAfter(() => {
          queue.cancelWake = undefined;
          pump(queue);
        }, held - now());
        return;
      }
      queue.waiting.sort((a, b) => (a.urgency === b.urgency ? a.seq - b.seq : a.urgency === "soon" ? -1 : 1));
      const next = queue.waiting.findIndex(({ handle }) => (queue.perModel.get(handle.name) ?? 0) < handle.capacity);
      if (next === -1) return;
      const [step] = queue.waiting.splice(next, 1);
      queue.running++;
      countModel(queue, step!.handle, 1);
      // Counted here, not when the call goes out: the next step in line has to see it.
      spend(queue, { requests: 1 });
      step!.start();
    }
  };

  /** Resolves once a background step may run on `queue`; the caller then owns one running slot. */
  const acquire = (queue: Queue, handle: QueuedHandle, urgency: Urgency): Promise<void> => {
    if (stopped) return Promise.reject(new DroppedError());
    return new Promise<void>((resolve, reject) => {
      queue.waiting.push({ handle, urgency, seq: seq++, start: resolve, drop: () => reject(new DroppedError()) });
      pump(queue);
    });
  };

  /** Runs one request to `queue`'s server; a 429 pauses its background work for the wait it asks. */
  const request = async <T>(queue: Queue, fn: () => PromiseLike<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      const wait = waitOf429(err, now());
      if (wait !== undefined) queue.pausedUntil = Math.max(queue.pausedUntil, now() + wait);
      throw err;
    }
  };

  const holdTurn = (handle: QueuedHandle): (() => void) => {
    const queue = queueOf(handle);
    queue.turns++;
    countModel(queue, handle, 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      queue.turns--;
      countModel(queue, handle, -1);
      pump(queue);
    };
  };

  const call = async <T>(handle: QueuedHandle, fn: () => Promise<T>): Promise<T> => {
    const queue = queueOf(handle);
    const job = jobs.getStore();
    if (job === undefined) {
      const release = holdTurn(handle);
      spend(queue, { requests: 1 });
      try {
        return await request(queue, fn);
      } finally {
        release();
      }
    }
    const asked = now();
    try {
      await acquire(queue, handle, job.urgency);
    } catch (err) {
      if (err instanceof DroppedError) job.dropped = true;
      throw err;
    }
    job.waitedMs += now() - asked;
    job.steps++;
    if (!job.models.includes(handle.name)) job.models.push(handle.name);
    try {
      return await request(queue, fn);
    } finally {
      queue.running--;
      countModel(queue, handle, -1);
      pump(queue);
    }
  };

  return {
    declare: (handle) => void queueOf(handle),
    holdTurn,
    call,
    async job(meta, fn) {
      const state: JobState = { urgency: meta.urgency, models: [], steps: 0, waitedMs: 0, dropped: false };
      const startedAt = now();
      // A job done without a model call (no correction to look for, a title already there) isn't worth an event.
      const report = (outcome: "done" | "failed" | "dropped") => {
        if (outcome === "done" && state.steps === 0) return;
        if (outcome === "dropped") (opts.log ?? console.error)(`[queue] ${meta.job} dropped: the agent stopped before it could run`);
        opts.emit?.({
          kind: "background.job",
          job: meta.job,
          urgency: meta.urgency,
          models: state.models,
          steps: state.steps,
          waitedMs: state.waitedMs,
          ms: now() - startedAt,
          outcome,
        });
      };
      try {
        const result = await jobs.run(state, fn);
        report(state.dropped ? "dropped" : "done");
        return result;
      } catch (err) {
        report(state.dropped || err instanceof DroppedError ? "dropped" : "failed");
        throw err;
      }
    },
    languageModel(handle, model) {
      const queue = queueOf(handle);
      return wrapLanguageModel({
        model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
        middleware: {
          wrapGenerate: ({ doGenerate }) => call(handle, () => generated(queue, doGenerate)),
          // Its slot is held until the stream ends, errors or is cancelled, not only until the call returns its stream.
          wrapStream: ({ doStream }) =>
            new Promise((resolveResult, rejectResult) => {
              call(handle, () => new Promise<void>((end, fail) => streamed(queue, doStream, end).then(resolveResult, fail))).catch(rejectResult);
            }),
        },
      });
    },
    embeddingModel(handle, model) {
      const queue = queueOf(handle);
      return wrapEmbeddingModel({
        model: model as Parameters<typeof wrapEmbeddingModel>[0]["model"],
        middleware: {
          wrapEmbed: ({ doEmbed }) =>
            call(handle, async () => {
              const result = await doEmbed();
              spend(queue, { tokens: result.usage?.tokens ?? 0 });
              return result;
            }),
        },
      });
    },
    turnModel(handle, model) {
      const queue = queueOf(handle);
      const counted = <T>(fn: () => PromiseLike<T>): Promise<T> => {
        spend(queue, { requests: 1 });
        return request(queue, fn);
      };
      return wrapLanguageModel({
        model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
        middleware: {
          wrapGenerate: ({ doGenerate }) => counted(() => generated(queue, doGenerate)),
          wrapStream: ({ doStream }) => counted(() => streamed(queue, doStream)),
        },
      });
    },
    stop() {
      stopped = true;
      for (const queue of queues.values()) {
        queue.cancelWake?.();
        queue.cancelWake = undefined;
        const dropped = queue.waiting.splice(0);
        for (const step of dropped) step.drop();
      }
    },
  };

  /** A generation, its tokens counted on `queue`'s server. */
  async function generated<R extends { usage?: unknown }>(queue: Queue, doGenerate: () => PromiseLike<R>): Promise<R> {
    const result = await doGenerate();
    spend(queue, { tokens: tokensOf(result.usage) });
    return result;
  }

  /** A streamed call, its stream passed through: the tokens its `finish` part reports are counted on `queue`'s server, and `onEnd` is called once it ends, errors or is cancelled. */
  async function streamed<R extends { stream: ReadableStream<unknown> }>(queue: Queue, doStream: () => PromiseLike<R>, onEnd: () => void = () => {}): Promise<R> {
    const result = await doStream();
    const reader = result.stream.getReader();
    const stream = new ReadableStream<unknown>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            onEnd();
            return;
          }
          const part = value as { type?: unknown; usage?: unknown } | undefined;
          if (part?.type === "finish") spend(queue, { tokens: tokensOf(part.usage) });
          controller.enqueue(value);
        } catch (err) {
          controller.error(err);
          onEnd();
        }
      },
      async cancel(reason) {
        onEnd();
        await reader.cancel(reason);
      },
    });
    return { ...result, stream };
  }
}
