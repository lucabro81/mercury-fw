/**
 * Tests for the core's queue of model work (#383, #458): one queue per server,
 * where turns are never held back, work nobody waits on runs a model call at a
 * time in the slots turns leave free, `soon` before `idle`, within the
 * server's per-minute limits and after the wait a 429 asked for, and a stop
 * drops what's still waiting. Every wait here is a promise the test resolves
 * itself, or a clock it moves by hand: no timers, no wall clock.
 */
import { describe, expect, test } from "bun:test";
import { createScheduler, DroppedError } from "./scheduler.ts";
import { APICallError } from "ai";
import { fakeEmbedding, fakeModel, fakeServer } from "./__fixtures__/fake-models.ts";
import { convertArrayToReadableStream, convertReadableStreamToArray, MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";

/** A promise the test settles by hand. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets every already-settled promise's continuations run. */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A step on `handle` inside a job of its own, recording when it starts; it ends when the returned `finish` is called. */
function backgroundStep(
  scheduler: ReturnType<typeof createScheduler>,
  handle: Parameters<ReturnType<typeof createScheduler>["call"]>[0],
  label: string,
  started: string[],
  urgency: "soon" | "idle" = "idle",
) {
  const done = deferred();
  const result = scheduler.job({ job: "memory:capture", urgency }, () =>
    scheduler.call(handle, async () => {
      started.push(label);
      await done.promise;
      return label;
    }),
  );
  return { finish: () => done.resolve(), result };
}

describe("scheduler: one slot (a model served one request at a time)", () => {
  test("background work runs at once when nobody is in a turn", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const step = backgroundStep(scheduler, model, "a", started);
    await flush();
    expect(started).toEqual(["a"]);
    step.finish();
    expect(await step.result).toBe("a");
  });

  test("it waits while a turn runs or waits, and starts once the turn ends", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const release = scheduler.holdTurn(model);
    const step = backgroundStep(scheduler, model, "a", started);
    await flush();
    expect(started).toEqual([]);
    release();
    await flush();
    expect(started).toEqual(["a"]);
    step.finish();
    await step.result;
  });

  test("a turn arriving mid-job goes before the job's next step", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const order: string[] = [];
    const first = deferred();
    const job = scheduler.job({ job: "memory:capture", urgency: "idle" }, async () => {
      await scheduler.call(model, async () => {
        order.push("step 1");
        await first.promise;
      });
      await scheduler.call(model, async () => {
        order.push("step 2");
      });
    });
    await flush();
    expect(order).toEqual(["step 1"]);
    // The turn isn't held back: it counts at once, and the next step waits for it.
    const release = scheduler.holdTurn(model);
    order.push("turn");
    first.resolve();
    await flush();
    expect(order).toEqual(["step 1", "turn"]);
    release();
    await job;
    expect(order).toEqual(["step 1", "turn", "step 2"]);
  });

  test("two turns: background waits for both", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const a = scheduler.holdTurn(model);
    const b = scheduler.holdTurn(model);
    const step = backgroundStep(scheduler, model, "x", started);
    a();
    await flush();
    expect(started).toEqual([]);
    b();
    await flush();
    expect(started).toEqual(["x"]);
    step.finish();
    await step.result;
  });

  test("releasing a turn twice counts it once", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const a = scheduler.holdTurn(model);
    const b = scheduler.holdTurn(model);
    a();
    a();
    const step = backgroundStep(scheduler, model, "x", started);
    await flush();
    expect(started).toEqual([]);
    b();
    await flush();
    expect(started).toEqual(["x"]);
    step.finish();
    await step.result;
  });

  test("background steps run one at a time", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const a = backgroundStep(scheduler, model, "a", started);
    const b = backgroundStep(scheduler, model, "b", started);
    await flush();
    expect(started).toEqual(["a"]);
    a.finish();
    await flush();
    expect(started).toEqual(["a", "b"]);
    b.finish();
    await Promise.all([a.result, b.result]);
  });
});

describe("scheduler: several slots", () => {
  test("capacity 8, 2 for background: background never goes past 2, and six turns always fit", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("gemma", { server: fakeServer({ capacity: 8, backgroundSlots: 2 }) });
    const started: string[] = [];
    const steps = ["a", "b", "c", "d"].map((label) => backgroundStep(scheduler, model, label, started));
    await flush();
    expect(started).toEqual(["a", "b"]);
    // Six turns fit in the slots left beside the two steps: none of them waits.
    const turns = Array.from({ length: 6 }, () => scheduler.holdTurn(model));
    steps[0]!.finish();
    await flush();
    expect(started).toEqual(["a", "b", "c"]);
    // A seventh turn takes the slot a finished step leaves: the next one waits.
    turns.push(scheduler.holdTurn(model));
    steps[1]!.finish();
    await flush();
    expect(started).toEqual(["a", "b", "c"]);
    turns[0]!();
    await flush();
    expect(started).toEqual(["a", "b", "c", "d"]);
    for (const release of turns) release();
    for (const step of steps) step.finish();
    await Promise.all(steps.map((s) => s.result));
  });

  test("background fills only what turns leave free", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("gemma", { server: fakeServer({ capacity: 4, backgroundSlots: 2 }) });
    const started: string[] = [];
    const turns = [scheduler.holdTurn(model), scheduler.holdTurn(model), scheduler.holdTurn(model)];
    const a = backgroundStep(scheduler, model, "a", started);
    const b = backgroundStep(scheduler, model, "b", started);
    await flush();
    expect(started).toEqual(["a"]);
    turns[0]!();
    await flush();
    expect(started).toEqual(["a", "b"]);
    for (const release of turns) release();
    a.finish();
    b.finish();
    await Promise.all([a.result, b.result]);
  });
});

describe("scheduler: urgency", () => {
  test("soon goes before idle; the same urgency keeps its order", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const release = scheduler.holdTurn(model);
    const steps = [
      backgroundStep(scheduler, model, "idle 1", started, "idle"),
      backgroundStep(scheduler, model, "soon 1", started, "soon"),
      backgroundStep(scheduler, model, "idle 2", started, "idle"),
      backgroundStep(scheduler, model, "soon 2", started, "soon"),
    ];
    release();
    for (let i = 0; i < steps.length; i++) {
      await flush();
      expect(started).toHaveLength(i + 1);
      steps.find((s, j) => started[i] === ["idle 1", "soon 1", "idle 2", "soon 2"][j])!.finish();
    }
    expect(started).toEqual(["soon 1", "soon 2", "idle 1", "idle 2"]);
    await Promise.all(steps.map((s) => s.result));
  });

  test("a soon job still waits for turns", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const release = scheduler.holdTurn(model);
    const step = backgroundStep(scheduler, model, "titles:title", started, "soon");
    await flush();
    expect(started).toEqual([]);
    release();
    await flush();
    expect(started).toEqual(["titles:title"]);
    step.finish();
    await step.result;
  });
});

describe("scheduler: one queue per server (#458)", () => {
  // Two models on one GPU used to have a queue each, so background work on the second slowed the people waiting on the first.
  test("a turn on one model holds background work on another model of the same server", async () => {
    const scheduler = createScheduler();
    const gpu = fakeServer({ name: "gpu" });
    const started: string[] = [];
    const release = scheduler.holdTurn(fakeModel("big", { server: gpu }));
    const small = backgroundStep(scheduler, fakeModel("small", { server: gpu }), "on small", started);
    const embedding = backgroundStep(scheduler, fakeEmbedding("nomic", { server: gpu }), "on nomic", started);
    await flush();
    expect(started).toEqual([]);
    release();
    await flush();
    expect(started).toEqual(["on small"]);
    small.finish();
    await flush();
    expect(started).toEqual(["on small", "on nomic"]);
    embedding.finish();
    await Promise.all([small.result, embedding.result]);
  });

  test("a turn on one server doesn't hold background work on another", async () => {
    const scheduler = createScheduler();
    const started: string[] = [];
    const release = scheduler.holdTurn(fakeModel("big", { server: fakeServer({ name: "gpu" }) }));
    const step = backgroundStep(scheduler, fakeModel("small", { server: fakeServer({ name: "cpu" }) }), "on cpu", started);
    await flush();
    expect(started).toEqual(["on cpu"]);
    release();
    step.finish();
    await step.result;
  });

  test("the background slots are shared by the server's models", async () => {
    const scheduler = createScheduler();
    const gpu = fakeServer({ capacity: 4, backgroundSlots: 2 });
    const started: string[] = [];
    const steps = ["a", "b", "c"].map((name) => backgroundStep(scheduler, fakeModel(name, { server: gpu }), name, started));
    await flush();
    expect(started).toEqual(["a", "b"]);
    for (const step of steps) step.finish();
    await Promise.all(steps.map((s) => s.result));
    expect(started).toEqual(["a", "b", "c"]);
  });
});

describe("scheduler: a model's own cap (#458)", () => {
  test("a model at its cap keeps its background step waiting, and another model's goes past it", async () => {
    const scheduler = createScheduler();
    const gpu = fakeServer({ capacity: 4, backgroundSlots: 3 });
    const one = fakeModel("one", { server: gpu, capacity: 1 });
    const started: string[] = [];
    const first = backgroundStep(scheduler, one, "one 1", started);
    const second = backgroundStep(scheduler, one, "one 2", started);
    const other = backgroundStep(scheduler, fakeModel("other", { server: gpu }), "other", started);
    await flush();
    expect(started).toEqual(["one 1", "other"]);
    first.finish();
    await flush();
    expect(started).toEqual(["one 1", "other", "one 2"]);
    second.finish();
    other.finish();
    await Promise.all([first.result, second.result, other.result]);
  });

  test("turns count in the cap, and aren't held back by it", async () => {
    const scheduler = createScheduler();
    const gpu = fakeServer({ capacity: 4, backgroundSlots: 3 });
    const model = fakeModel("one", { server: gpu, capacity: 1 });
    const started: string[] = [];
    const release = scheduler.holdTurn(model);
    const step = backgroundStep(scheduler, model, "bg", started);
    await scheduler.call(model, async () => void started.push("turn call"));
    expect(started).toEqual(["turn call"]);
    release();
    await flush();
    expect(started).toEqual(["turn call", "bg"]);
    step.finish();
    await step.result;
  });

  // The server runs a model by its name: a second handle on it, with other settings, isn't another model there.
  test("two handles with one name are one model for the cap", async () => {
    const scheduler = createScheduler();
    const gpu = fakeServer({ capacity: 4, backgroundSlots: 3 });
    const started: string[] = [];
    const release = scheduler.holdTurn(fakeModel("qwen", { server: gpu, capacity: 1 }));
    const step = backgroundStep(scheduler, fakeModel("qwen", { server: gpu, capacity: 1, think: false }), "bg", started);
    await flush();
    expect(started).toEqual([]);
    release();
    await flush();
    expect(started).toEqual(["bg"]);
    step.finish();
    await step.result;
  });
});

/** A clock the test moves by hand: `advance` moves the time and runs the wake-ups that came due, in order. */
function handClock() {
  let time = 1_000_000;
  let wakes: Array<{ at: number; fn: () => void }> = [];
  return {
    now: () => time,
    wakeAfter: (fn: () => void, ms: number) => {
      const wake = { at: time + ms, fn };
      wakes.push(wake);
      return () => {
        wakes = wakes.filter((w) => w !== wake);
      };
    },
    pending: () => wakes.length,
    advance: async (ms: number) => {
      await flush();
      const end = time + ms;
      for (;;) {
        const next = wakes.filter((w) => w.at <= end).sort((a, b) => a.at - b.at)[0];
        if (next === undefined) break;
        wakes = wakes.filter((w) => w !== next);
        time = next.at;
        next.fn();
        await flush();
      }
      time = end;
      await flush();
    },
  };
}

type Callable = { doGenerate: (o: unknown) => Promise<unknown>; doStream: (o: unknown) => Promise<{ stream: ReadableStream<unknown> }> };

/** The usage a language model's call reports, `total` tokens in all. */
const usage = (total: number) => ({ inputTokens: { total: total - 1 }, outputTokens: { total: 1 } });

describe("scheduler: per-minute limits (#458)", () => {
  test("requests: background waits for the oldest to leave the last minute; turns count and never wait", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const model = fakeModel("m", { server: fakeServer({ capacity: 8, backgroundSlots: 4, limits: { requestsPerMinute: 2 } }) });
    const done: string[] = [];
    const inJob = (label: string) => scheduler.job({ job: "memory:capture", urgency: "idle" }, () => scheduler.call(model, async () => void done.push(label)));
    await scheduler.call(model, async () => void done.push("turn 1"));
    await clock.advance(10_000);
    const jobs = [inJob("bg 1"), inJob("bg 2"), inJob("bg 3")];
    await flush();
    expect(done).toEqual(["turn 1", "bg 1"]);
    // Over the limit, a turn still goes, and counts: 3 requests in the minute.
    await scheduler.call(model, async () => void done.push("turn 2"));
    await clock.advance(49_999);
    expect(done).toEqual(["turn 1", "bg 1", "turn 2"]);
    // At 60 s turn 1 leaves: two are still in the window, so nothing starts; at 70 s both leave.
    await clock.advance(1);
    expect(done).toHaveLength(3);
    await clock.advance(10_000);
    expect(done).toEqual(["turn 1", "bg 1", "turn 2", "bg 2", "bg 3"]);
    await Promise.all(jobs);
    expect(clock.pending()).toBe(0);
  });

  test("tokens: what each call reports is counted, a generation's, a stream's and an embedding's", async () => {
    const reports: Array<[string, (s: ReturnType<typeof createScheduler>, server: ReturnType<typeof fakeServer>) => Promise<unknown>]> = [
      [
        "a generation",
        (s, server) =>
          (s.languageModel(fakeModel("m", { server }), new MockLanguageModelV4({ doGenerate: async () => ({ usage: usage(100) }) as never })) as unknown as Callable).doGenerate({ prompt: [] }),
      ],
      [
        "a stream",
        async (s, server) => {
          const raw = new MockLanguageModelV4({ doStream: async () => ({ stream: convertArrayToReadableStream([{ type: "text-delta" }, { type: "finish", usage: usage(100) }]) }) as never });
          const { stream } = await (s.languageModel(fakeModel("m", { server }), raw) as unknown as Callable).doStream({ prompt: [] });
          await convertReadableStreamToArray(stream);
        },
      ],
      [
        "a turn's generation",
        (s, server) =>
          (s.turnModel(fakeModel("m", { server }), new MockLanguageModelV4({ doGenerate: async () => ({ usage: usage(100) }) as never })) as unknown as Callable).doGenerate({ prompt: [] }),
      ],
      [
        "a turn's stream",
        async (s, server) => {
          const raw = new MockLanguageModelV4({ doStream: async () => ({ stream: convertArrayToReadableStream([{ type: "text-delta" }, { type: "finish", usage: usage(100) }]) }) as never });
          const { stream } = await (s.turnModel(fakeModel("m", { server }), raw) as unknown as Callable).doStream({ prompt: [] });
          await convertReadableStreamToArray(stream);
        },
      ],
      [
        "an embedding",
        (s, server) =>
          (
            s.embeddingModel(fakeEmbedding("e", { server }), new MockEmbeddingModelV4({ doEmbed: async () => ({ embeddings: [[1]], usage: { tokens: 100 } }) as never })) as unknown as {
              doEmbed: (o: unknown) => Promise<unknown>;
            }
          ).doEmbed({ values: ["x"] }),
      ],
    ];
    for (const [what, run] of reports) {
      const clock = handClock();
      const scheduler = createScheduler(clock);
      const server = fakeServer({ capacity: 8, limits: { tokensPerMinute: 100 } });
      await run(scheduler, server);
      await flush();
      const started: string[] = [];
      const step = backgroundStep(scheduler, fakeModel("m", { server }), what, started);
      await clock.advance(59_999);
      expect(started).toEqual([]);
      await clock.advance(1);
      expect(started).toEqual([what]);
      step.finish();
      await step.result;
    }
  });

  test("a turn model's calls count in the window without taking a slot: the turn already holds one", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const server = fakeServer({ capacity: 2, limits: { requestsPerMinute: 1 } });
    const handle = fakeModel("m", { server });
    const pending = deferred<never>();
    const turnModel = scheduler.turnModel(handle, new MockLanguageModelV4({ doGenerate: () => pending.promise })) as unknown as Callable;
    const release = scheduler.holdTurn(handle);
    const answering = turnModel.doGenerate({ prompt: [] });
    await flush();
    const started: string[] = [];
    const step = backgroundStep(scheduler, handle, "bg", started);
    await flush();
    expect(started).toEqual([]);
    // The minute over, the second slot is free though the turn's call is still running.
    await clock.advance(60_000);
    expect(started).toEqual(["bg"]);
    pending.resolve({ usage: usage(5) } as never);
    await answering;
    release();
    step.finish();
    await step.result;
  });

  test("stop leaves no wake-up behind", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const model = fakeModel("m", { server: fakeServer({ limits: { requestsPerMinute: 1 } }) });
    await scheduler.call(model, async () => {});
    const waiting = backgroundStep(scheduler, model, "bg", []);
    await flush();
    expect(clock.pending()).toBe(1);
    scheduler.stop();
    await expect(waiting.result).rejects.toBeInstanceOf(DroppedError);
    expect(clock.pending()).toBe(0);
  });
});

describe("scheduler: a 429 pauses the server's background work (#458)", () => {
  /** A 429 as the AI SDK's providers throw it. */
  const tooMany = (responseHeaders?: Record<string, string>, statusCode = 429) =>
    new APICallError({ message: "slow down", url: "http://api.example", requestBodyValues: {}, statusCode, ...(responseHeaders === undefined ? {} : { responseHeaders }) });

  /** How long background work waits after a turn's call failed with `err`, up to two minutes and a half. */
  async function pauseAfter(err: unknown): Promise<number> {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const model = fakeModel("m", { server: fakeServer({ name: "api", capacity: 4 }) });
    await scheduler.call(model, () => Promise.reject(err)).catch(() => {});
    let startedAt: number | undefined;
    const before = clock.now();
    const job = scheduler.job({ job: "memory:capture", urgency: "idle" }, () =>
      scheduler.call(model, async () => {
        startedAt = clock.now();
      }),
    );
    await clock.advance(150_000);
    await job;
    return startedAt! - before;
  }

  test("for the wait it gives: retry-after-ms, retry-after in seconds or as a date; a minute without one", async () => {
    expect(await pauseAfter(tooMany({ "retry-after-ms": "1500", "retry-after": "30" }))).toBe(1500);
    expect(await pauseAfter(tooMany({ "retry-after": "30" }))).toBe(30_000);
    // The test clock starts at 1 000 000 ms after the epoch: 00:16:40.
    expect(await pauseAfter(tooMany({ "retry-after": "Thu, 01 Jan 1970 00:17:00 GMT" }))).toBe(20_000);
    // Longer than the AI SDK itself would wait: the pause still lasts it all.
    expect(await pauseAfter(tooMany({ "retry-after": "120" }))).toBe(120_000);
    expect(await pauseAfter(tooMany())).toBe(60_000);
    expect(await pauseAfter(tooMany({ "retry-after": "soon" }))).toBe(60_000);
  });

  test("any other failure pauses nothing", async () => {
    expect(await pauseAfter(tooMany({ "retry-after": "30" }, 500))).toBe(0);
    expect(await pauseAfter(new Error("boom"))).toBe(0);
  });

  test("turns go on during the pause, and other servers aren't paused", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const api = fakeModel("m", { server: fakeServer({ name: "api", capacity: 4 }) });
    await scheduler.call(api, () => Promise.reject(tooMany())).catch(() => {});
    expect(await scheduler.call(api, async () => "answered")).toBe("answered");
    const started: string[] = [];
    const step = backgroundStep(scheduler, fakeModel("m", { server: fakeServer({ name: "gpu" }) }), "on gpu", started);
    await flush();
    expect(started).toEqual(["on gpu"]);
    step.finish();
    await step.result;
  });

  // The AI SDK retries a 429 itself: the retry is a new call, so a job's goes back through the queue.
  test("a background step's own 429 frees its slot, and its retry waits for the pause", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const model = fakeModel("m", { server: fakeServer({ name: "api" }) });
    const tries: number[] = [];
    const job = scheduler.job({ job: "titles:title", urgency: "soon" }, async () => {
      const attempt = () =>
        scheduler.call(model, async () => {
          tries.push(clock.now());
          if (tries.length === 1) throw tooMany({ "retry-after": "5" });
          return "title";
        });
      return attempt().catch(attempt);
    });
    await flush();
    expect(tries).toHaveLength(1);
    await clock.advance(5000);
    expect(await job).toBe("title");
    expect(tries[1]! - tries[0]!).toBe(5000);
  });

  test("a job's stream refused with a 429 fails its caller, frees the slot and pauses the next step", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const model = fakeModel("m", { server: fakeServer({ name: "api" }) });
    const raw = new MockLanguageModelV4({ doStream: () => Promise.reject(tooMany({ "retry-after": "5" })) });
    const wrapped = scheduler.languageModel(model, raw) as unknown as Callable;
    await expect(scheduler.job({ job: "titles:title", urgency: "soon" }, () => wrapped.doStream({ prompt: [] }))).rejects.toThrow("slow down");
    const started: string[] = [];
    const step = backgroundStep(scheduler, model, "bg", started);
    await clock.advance(4999);
    expect(started).toEqual([]);
    await clock.advance(1);
    expect(started).toEqual(["bg"]);
    step.finish();
    await step.result;
  });

  // A timer longer than 2^31-1 ms fires at once: the queue would wake, find the pause and set it again, without end.
  test("a wait longer than a timer can hold is waited in pieces", async () => {
    const waits: number[] = [];
    const clock = handClock();
    const scheduler = createScheduler({ now: clock.now, wakeAfter: (fn, ms) => (waits.push(ms), clock.wakeAfter(fn, ms)) });
    const model = fakeModel("m", { server: fakeServer({ name: "api" }) });
    const days30 = 30 * 24 * 3600 * 1000;
    await scheduler.call(model, () => Promise.reject(tooMany({ "retry-after-ms": String(days30) }))).catch(() => {});
    const started: string[] = [];
    const step = backgroundStep(scheduler, model, "bg", started);
    await clock.advance(days30 - 1);
    expect(started).toEqual([]);
    await clock.advance(1);
    expect(started).toEqual(["bg"]);
    expect(waits).toEqual([2 ** 31 - 1, days30 - (2 ** 31 - 1)]);
    step.finish();
    await step.result;
  });

  test("a turn model's 429 pauses it too", async () => {
    const clock = handClock();
    const scheduler = createScheduler(clock);
    const model = fakeModel("m", { server: fakeServer({ name: "api", capacity: 4 }) });
    const raw = new MockLanguageModelV4({ doStream: () => Promise.reject(tooMany({ "retry-after": "5" })) });
    await expect((scheduler.turnModel(model, raw) as unknown as Callable).doStream({ prompt: [] })).rejects.toThrow("slow down");
    const started: string[] = [];
    const step = backgroundStep(scheduler, model, "bg", started);
    await flush();
    expect(started).toEqual([]);
    await clock.advance(5000);
    expect(started).toEqual(["bg"]);
    step.finish();
    await step.result;
  });
});

describe("scheduler: a call outside a job is turn work", () => {
  test("it never waits, and background waits for it", async () => {
    const scheduler = createScheduler();
    const own = fakeModel("query-writer");
    const started: string[] = [];
    const turnCall = deferred();
    const call = scheduler.call(own, async () => {
      started.push("turn call");
      await turnCall.promise;
    });
    const step = backgroundStep(scheduler, own, "bg", started);
    await flush();
    expect(started).toEqual(["turn call"]);
    turnCall.resolve();
    await call;
    await flush();
    expect(started).toEqual(["turn call", "bg"]);
    step.finish();
    await step.result;
  });

  test("a turn call runs even while background fills the model", async () => {
    const scheduler = createScheduler();
    const own = fakeModel("query-writer");
    const started: string[] = [];
    const step = backgroundStep(scheduler, own, "bg", started);
    await flush();
    await scheduler.call(own, async () => {
      started.push("turn call");
    });
    expect(started).toEqual(["bg", "turn call"]);
    step.finish();
    await step.result;
  });
});

describe("scheduler: failures and stop", () => {
  test("a failing step frees its slot, ends its job, and the others go on", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const failing = scheduler.job({ job: "titles:title", urgency: "soon" }, () =>
      scheduler.call(model, async () => {
        throw new Error("model down");
      }),
    );
    const other = backgroundStep(scheduler, model, "after", started);
    await expect(failing).rejects.toThrow("model down");
    await flush();
    expect(started).toEqual(["after"]);
    other.finish();
    await other.result;
  });

  test("stop drops the steps still waiting and refuses new ones; the running one finishes", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    const started: string[] = [];
    const running = backgroundStep(scheduler, model, "running", started);
    const waiting = backgroundStep(scheduler, model, "waiting", started);
    await flush();
    scheduler.stop();
    await expect(waiting.result).rejects.toBeInstanceOf(DroppedError);
    running.finish();
    expect(await running.result).toBe("running");
    const late = backgroundStep(scheduler, model, "late", started);
    await expect(late.result).rejects.toBeInstanceOf(DroppedError);
    expect(started).toEqual(["running"]);
  });

  test("turn calls still run after stop", async () => {
    const scheduler = createScheduler();
    const model = fakeModel("qwen");
    scheduler.stop();
    expect(await scheduler.call(model, async () => "answered")).toBe("answered");
  });
});

describe("scheduler: the background.job event", () => {
  test("one event per job: its name, urgency, models, steps, the time spent waiting and in all", async () => {
    let clock = 0;
    const events: Array<Record<string, unknown>> = [];
    const scheduler = createScheduler({ now: () => clock, emit: (event) => events.push(event) });
    const model = fakeModel("qwen");
    const embedding = fakeEmbedding("nomic");
    const release = scheduler.holdTurn(model);
    const job = scheduler.job({ job: "memory:capture", urgency: "idle" }, async () => {
      await scheduler.call(model, async () => {
        clock += 300;
      });
      await scheduler.call(embedding, async () => {
        clock += 20;
      });
    });
    clock += 1000;
    release();
    await job;
    expect(events).toEqual([
      { kind: "background.job", job: "memory:capture", urgency: "idle", models: ["qwen", "nomic"], steps: 2, waitedMs: 1000, ms: 1320, outcome: "done" },
    ]);
  });

  // #387: a plugin's job is named after the plugin.
  test("a plugin's job is reported under its own name", async () => {
    const events: Array<Record<string, unknown>> = [];
    const scheduler = createScheduler({ now: () => 0, emit: (event) => events.push(event) });
    const model = fakeModel("qwen");
    await scheduler.job({ job: "memo:index", urgency: "idle" }, () => scheduler.call(model, async () => {}));
    expect(events.map((e) => e.job)).toEqual(["memo:index"]);
  });

  // #383: the turn's corrections, or a title that already exists, often need no model call: every turn would add an empty event.
  test("a job done without a model call reports nothing", async () => {
    const events: Array<Record<string, unknown>> = [];
    const scheduler = createScheduler({ emit: (event) => events.push(event) });
    await scheduler.job({ job: "corrections:correction", urgency: "soon" }, async () => "nothing to correct");
    expect(events).toEqual([]);
  });

  test("failed and dropped jobs say so", async () => {
    const events: Array<Record<string, unknown>> = [];
    const scheduler = createScheduler({ now: () => 0, emit: (event) => events.push(event) });
    const model = fakeModel("qwen");
    await scheduler
      .job({ job: "titles:title", urgency: "soon" }, () =>
        scheduler.call(model, async () => {
          throw new Error("down");
        }),
      )
      .catch(() => {});
    const release = scheduler.holdTurn(model);
    const dropped = scheduler.job({ job: "memory:capture", urgency: "idle" }, () => scheduler.call(model, async () => {})).catch(() => {});
    await flush();
    scheduler.stop();
    await dropped;
    release();
    expect(events.map((e) => [e.job, e.outcome, e.steps])).toEqual([
      ["titles:title", "failed", 1],
      ["memory:capture", "dropped", 0],
    ]);
  });

  test("each dropped job gets a log line", async () => {
    const lines: string[] = [];
    const scheduler = createScheduler({ log: (line) => lines.push(line) });
    const model = fakeModel("qwen");
    const release = scheduler.holdTurn(model);
    const job = scheduler.job({ job: "memory:capture", urgency: "idle" }, () => scheduler.call(model, async () => {})).catch(() => {});
    await flush();
    scheduler.stop();
    await job;
    release();
    expect(lines).toEqual(["[queue] memory:capture dropped: the agent stopped before it could run"]);
  });

  test("a job that swallowed a dropped step is still dropped", async () => {
    const events: Array<Record<string, unknown>> = [];
    const scheduler = createScheduler({ emit: (event) => events.push(event) });
    const model = fakeModel("qwen");
    const release = scheduler.holdTurn(model);
    const job = scheduler.job({ job: "memory:capture", urgency: "idle" }, async () => {
      await scheduler.call(model, async () => {}).catch(() => {});
    });
    await flush();
    scheduler.stop();
    await job;
    release();
    expect(events[0]?.outcome).toBe("dropped");
  });
});

describe("scheduler: what's checked at the start, whatever provider made the server (#458)", () => {
  /** Declares a model on a server made with `opts`. */
  const declare = (opts: Parameters<typeof fakeServer>[0], capacity?: number) => () =>
    createScheduler().declare(fakeModel("m", { server: fakeServer({ name: "gb10", ...opts }), ...(capacity === undefined ? {} : { capacity }) }));

  test("the server's capacity and background slots", () => {
    expect(declare({ capacity: 0 })).toThrow('server "gb10": capacity must be a whole number from 1 up, got 0');
    expect(declare({ capacity: 4, backgroundSlots: 0 })).toThrow('server "gb10": backgroundSlots must be a whole number from 1 up, got 0');
    expect(declare({ capacity: 4, backgroundSlots: 4 })).toThrow('server "gb10": backgroundSlots must be below capacity (4), got 4');
    expect(declare({ backgroundSlots: 2 })).toThrow('server "gb10": backgroundSlots must be 1 with capacity 1, got 2');
    expect(declare({ capacity: 4, backgroundSlots: 3 })).not.toThrow();
  });

  test("the server's per-minute limits", () => {
    expect(declare({ limits: { requestsPerMinute: 0 } })).toThrow('server "gb10": requestsPerMinute must be a whole number from 1 up, got 0');
    expect(declare({ limits: { tokensPerMinute: 1.5 } })).toThrow('server "gb10": tokensPerMinute must be a whole number from 1 up, got 1.5');
    expect(declare({ limits: { requestsPerMinute: 60, tokensPerMinute: 100_000 } })).not.toThrow();
  });

  test("a model's cap, the server's capacity at most, on every handle of the server", () => {
    expect(declare({ capacity: 2 }, 3)).toThrow('model "m" on server "gb10": capacity must be a whole number from 1 to the server\'s (2), got 3');
    expect(declare({ capacity: 2 }, 0)).toThrow('model "m" on server "gb10": capacity must be a whole number from 1 to the server\'s (2), got 0');
    const scheduler = createScheduler();
    const server = fakeServer({ name: "gb10", capacity: 2 });
    scheduler.declare(fakeModel("fits", { server }));
    expect(() => scheduler.holdTurn(fakeModel("doesn't", { server, capacity: 5 }))).toThrow("got 5");
  });

  test("two servers with one name are refused", () => {
    const scheduler = createScheduler();
    scheduler.declare(fakeModel("a", { server: fakeServer({ name: "gb10", endpoint: "http://one" }) }));
    expect(() => scheduler.declare(fakeModel("b", { server: fakeServer({ name: "gb10", endpoint: "http://two" }) }))).toThrow(
      'two servers are named "gb10" (http://one and http://two): give each its own name',
    );
  });

  // Two declarations would be two queues on one machine, which is what a server's own queue is there to avoid.
  test("one server declared twice is refused", () => {
    const scheduler = createScheduler();
    scheduler.declare(fakeModel("a", { server: fakeServer({ name: "gb10", endpoint: "http://one" }) }));
    expect(() => scheduler.declare(fakeModel("b", { server: fakeServer({ name: "gpu", endpoint: "http://one" }) }))).toThrow(
      'the fake server at http://one is declared twice, as "gb10" and "gpu": declare it once and put both models on it',
    );
  });
});

describe("scheduler: wrapped models", () => {
  test("a wrapped model's call inside a job is a step: it waits for the turn", async () => {
    const scheduler = createScheduler();
    const handle = fakeModel("qwen");
    const calls: string[] = [];
    const raw = new MockLanguageModelV4({
      doGenerate: async () => {
        calls.push("generate");
        return { marker: true } as never;
      },
    });
    const wrapped = scheduler.languageModel(handle, raw) as unknown as Callable;
    const release = scheduler.holdTurn(handle);
    const job = scheduler.job({ job: "titles:title", urgency: "soon" }, () => wrapped.doGenerate({ prompt: [] }));
    await flush();
    expect(calls).toEqual([]);
    release();
    expect(await job).toEqual({ marker: true });
    expect(calls).toEqual(["generate"]);
  });

  test("a streamed step keeps its slot until its stream ends", async () => {
    const scheduler = createScheduler();
    const handle = fakeModel("qwen");
    const started: string[] = [];
    const raw = new MockLanguageModelV4({
      doStream: async () => ({ stream: convertArrayToReadableStream(["a", "b"]) }) as never,
    });
    const wrapped = scheduler.languageModel(handle, raw) as unknown as Callable;
    const streamed = await scheduler.job({ job: "memory:capture", urgency: "idle" }, () => wrapped.doStream({ prompt: [] }));
    const next = backgroundStep(scheduler, handle, "next", started);
    await flush();
    expect(started).toEqual([]);
    expect(await convertReadableStreamToArray(streamed.stream)).toEqual(["a", "b"]);
    await flush();
    expect(started).toEqual(["next"]);
    next.finish();
    await next.result;
  });

  test("a streamed step cancelled early frees its slot", async () => {
    const scheduler = createScheduler();
    const handle = fakeModel("qwen");
    const started: string[] = [];
    const raw = new MockLanguageModelV4({
      doStream: async () => ({ stream: convertArrayToReadableStream(["a", "b"]) }) as never,
    });
    const wrapped = scheduler.languageModel(handle, raw) as unknown as Callable;
    const streamed = await scheduler.job({ job: "memory:capture", urgency: "idle" }, () => wrapped.doStream({ prompt: [] }));
    const next = backgroundStep(scheduler, handle, "next", started);
    await streamed.stream.cancel();
    await flush();
    expect(started).toEqual(["next"]);
    next.finish();
    await next.result;
  });

  test("a wrapped embedding model's call inside a job is a step on its server's queue", async () => {
    const scheduler = createScheduler();
    const handle = fakeEmbedding("nomic");
    const raw = new MockEmbeddingModelV4({ doEmbed: async () => ({ embeddings: [[1, 2]] }) as never });
    const wrapped = scheduler.embeddingModel(handle, raw) as unknown as { doEmbed: (o: unknown) => Promise<unknown> };
    const release = scheduler.holdTurn(handle);
    let done = false;
    const job = scheduler.job({ job: "memory:capture", urgency: "idle" }, () => wrapped.doEmbed({ values: ["x"] })).then((r) => {
      done = true;
      return r;
    });
    await flush();
    expect(done).toBe(false);
    release();
    expect(await job).toEqual({ embeddings: [[1, 2]] });
  });
});
