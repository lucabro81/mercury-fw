import { describe, expect, test } from "bun:test";
import { PLUGIN_API_VERSION, type Plugin } from "@mercury-fw/plugin-types";
import type { Bench, Composition, Fixture, RunCli, Suite, Task } from "./contract.ts";
import { runBatch, selectTasks, type Conversation, type HarnessDeps } from "./harness.ts";
import type { ModelEntry } from "./models.ts";

const MODEL: ModelEntry = { key: "q", handle: { name: "qwen3.8:27b" } as never, model: "qwen3.8:27b", settings: { think: true } };

const ok = (data: unknown) => ({ ok: true as const, data });

/** A step with one tool call and its result, and a step with the model's text, as `/dump` has them. */
function callStep(id: string, command: string, output: unknown) {
  return {
    content: [
      { type: "tool-call", toolCallId: id, toolName: "jiraCommand", input: { command } },
      { type: "tool-result", toolCallId: id, output },
    ],
  };
}
const textStep = (text: string) => ({ content: [{ type: "text", text }] });

/** A plugin factory remembering the CLI runner it was built on, so a fake turn can call it like the tool would. */
function suiteWith(tasks: Task[], fixtures: Fixture[] = []): { suite: Suite; cli: () => RunCli } {
  let last: RunCli | undefined;
  const suite: Suite = {
    compose: ({ runCli }) => {
      last = runCli;
      return {
        plugins: [{
          apiVersion: PLUGIN_API_VERSION,
          name: "jira",
          actsAs: "person",
          skills: [{ name: "jira", description: "Jira.", body: "own body" }],
          build: () => ({}),
        } as unknown as Plugin],
      };
    },
    fixtures,
    tasks,
  };
  return { suite, cli: () => last! };
}

const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  split: "train",
  taskType: "search",
  turns: ["list my issues"],
  check: (_run, e) => e.answer("done"),
  ...over,
});

/** Deps whose conversation answers every turn with `reply(text, cli)`, recording what it saw. */
function fakeDeps(reply: (text: string, cli: RunCli) => Promise<{ steps: unknown[]; text: string }>, cli: () => RunCli) {
  const seen = { models: [] as ModelEntry[], compositions: [] as Composition[], dirs: [] as string[], removed: [] as string[], closed: 0 };
  let clock = 0;
  let dirs = 0;
  const deps: HarnessDeps = {
    open: async (composition, dir, model): Promise<Conversation> => {
      seen.models.push(model);
      seen.compositions.push(composition);
      seen.dirs.push(dir);
      return { send: (text) => reply(text, cli()), close: async () => void seen.closed++ };
    },
    makeDir: async () => `/tmp/task-${++dirs}`,
    removeDir: async (path) => void seen.removed.push(path),
    writeFiles: async () => {},
    now: () => (clock += 500),
  };
  return { deps, seen };
}

describe("runBatch", () => {
  test("a task whose checks all pass scores hard 1 and soft 1, with its calls and answer", async () => {
    const { suite, cli } = suiteWith([task({ check: (_r, e) => (e.call("jiraCommand"), e.answer("done")) })]);
    const { deps } = fakeDeps(async () => ({ steps: [callStep("1", "jira issue search", { ok: true }), textStep("all done")], text: "all done" }), cli);
    const [result] = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(result).toEqual({
      id: "t1",
      split: "train",
      taskType: "search",
      hard: 1,
      soft: 1,
      checks: [
        { label: "a jiraCommand call", ok: true },
        { label: 'answer contains "done"', ok: true },
      ],
      turns: [
        {
          sent: "list my issues",
          calls: [{ tool: "jiraCommand", input: { command: "jira issue search" }, output: { ok: true }, ok: true, pending: false }],
          answer: "all done",
          seconds: 0.5,
        },
      ],
      misses: [],
      seconds: 1.5,
    });
  });

  test("a task passing some of its checks scores hard 0 and the passed fraction as soft", async () => {
    const check: Task["check"] = (_r, e) => {
      e.answer("done");
      e.answer("KAN-1");
      e.answer("KAN-2");
      e.call("jiraCommand");
    };
    const { suite, cli } = suiteWith([task({ check })]);
    const { deps } = fakeDeps(async () => ({ steps: [textStep("done: KAN-1")], text: "done: KAN-1" }), cli);
    const [result] = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(result?.hard).toBe(0);
    expect(result?.soft).toBe(0.5);
  });

  test("a task that checks nothing fails: it proves nothing", async () => {
    const { suite, cli } = suiteWith([task({ check: () => {} })]);
    const { deps } = fakeDeps(async () => ({ steps: [textStep("x")], text: "x" }), cli);
    const [result] = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(result).toMatchObject({ hard: 0, soft: 0, checks: [{ label: "the task made no checks", ok: false }] });
  });

  test("a check that throws keeps the checks made before and fails", async () => {
    const check: Task["check"] = (_r, e) => {
      e.answer("x");
      throw new Error("boom");
    };
    const { suite, cli } = suiteWith([task({ check })]);
    const { deps } = fakeDeps(async () => ({ steps: [textStep("x")], text: "x" }), cli);
    const [result] = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(result?.checks).toEqual([
      { label: 'answer contains "x"', ok: true },
      { label: "check threw: boom", ok: false },
    ]);
    expect(result).toMatchObject({ hard: 0, soft: 0.5 });
  });

  test("a turn that fails scores 0 with the error, keeps the turns before it, and still cleans up", async () => {
    const { suite, cli } = suiteWith([task({ turns: ["first", "second"] })]);
    let n = 0;
    const { deps, seen } = fakeDeps(async () => {
      if (++n === 2) throw new Error("model unreachable");
      return { steps: [textStep("one")], text: "one" };
    }, cli);
    const [result] = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(result).toMatchObject({
      hard: 0,
      soft: 0,
      error: "model unreachable",
      checks: [{ label: "run failed: model unreachable", ok: false }],
    });
    expect(result?.turns.map((t) => t.sent)).toEqual(["first"]);
    expect(seen.closed).toBe(1);
    expect(seen.removed).toEqual(["/tmp/task-1"]);
  });

  // The real case: the plugin's build() throwing (JIRA_SITE_URL unset) surfaces
  // when the conversation opens, and it must fail that task, not the batch.
  test("a failure opening the conversation is the task's, not the batch's", async () => {
    const { suite, cli } = suiteWith([task({ id: "a" }), task({ id: "b" })]);
    const { deps, seen } = fakeDeps(async () => ({ steps: [textStep("done")], text: "done" }), cli);
    const open = deps.open;
    let first = true;
    deps.open = async (plugin, vault, model) => {
      if (first) {
        first = false;
        throw new Error("the jira plugin didn't load: JIRA_SITE_URL is not set");
      }
      return open(plugin, vault, model);
    };
    const results = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(results.map((r) => [r.id, r.hard, r.error])).toEqual([
      ["a", 0, "the jira plugin didn't load: JIRA_SITE_URL is not set"],
      ["b", 1, undefined],
    ]);
    expect(seen.removed).toEqual(["/tmp/task-1", "/tmp/task-2"]);
  });

  test("a turn given as a function gets the turn before it", async () => {
    const { suite, cli } = suiteWith([task({ turns: ["first", (prev) => `follow-up to: ${prev.answer}`] })]);
    const sent: string[] = [];
    const { deps } = fakeDeps(async (text) => {
      sent.push(text);
      return { steps: [textStep(`answer ${sent.length}`)], text: "" };
    }, cli);
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(sent).toEqual(["first", "follow-up to: answer 1"]);
  });

  test("the answer is the model's text in the steps; a turn without calls or text falls back to the reply", async () => {
    const { suite, cli } = suiteWith([task({ turns: ["a", "b"], check: (_r, e) => e.answer("x") })]);
    let n = 0;
    const { deps } = fakeDeps(async () => (++n === 1 ? { steps: [textStep("from steps")], text: "from steps + list" } : { steps: [], text: "only reply" }), cli);
    const [result] = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(result?.turns.map((t) => t.answer)).toEqual(["from steps", "only reply"]);
  });

  test("the CLI answers from the task's fixtures first, then the plugin's, and records what neither answers", async () => {
    const own: Fixture = { command: ["issue", "search"], result: ok("task fixture") };
    const shared: Fixture[] = [
      { command: ["issue", "search"], result: ok("plugin fixture") },
      { command: ["user", "search"], result: ok("user") },
    ];
    const { suite, cli } = suiteWith([task({ id: "a", fixtures: [own] }), task({ id: "b" })], shared);
    const outputs: unknown[] = [];
    const { deps } = fakeDeps(async (_text, run) => {
      outputs.push(await run("jira", ["issue", "search"]));
      outputs.push(await run("jira", ["user", "search"]));
      await run("jira", ["sprint", "list"]);
      return { steps: [textStep("done")], text: "done" };
    }, cli);
    const results = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(outputs).toEqual([ok("task fixture"), ok("user"), ok("plugin fixture"), ok("user")]);
    expect(results.map((r) => r.misses)).toEqual([["jira sprint list"], ["jira sprint list"]]);
  });

  // Fixtures given as functions hold state (a transition moves an issue): each
  // task must start from a fresh one, or one task's writes reach the next.
  test("fixtures given as functions are made anew for every task", async () => {
    let made = 0;
    const counter = (): Fixture[] => {
      const n = ++made;
      return [{ command: ["whoami"], result: ok(n) }];
    };
    const { suite, cli } = suiteWith([task({ id: "a", fixtures: counter }), task({ id: "b", fixtures: counter })]);
    suite.fixtures = () => [{ command: ["shared"], result: ok("shared") }];
    const outputs: unknown[] = [];
    const { deps } = fakeDeps(async (_text, run) => {
      outputs.push(await run("jira", ["whoami"]), await run("jira", ["shared"]));
      return { steps: [textStep("done")], text: "done" };
    }, cli);
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(outputs).toEqual([ok(1), ok("shared"), ok(2), ok("shared")]);
  });

  test("each task gets its own folder, its own composition and the candidate skill", async () => {
    const { suite, cli } = suiteWith([task({ id: "a" }), task({ id: "b" })]);
    const { deps, seen } = fakeDeps(async () => ({ steps: [textStep("done")], text: "done" }), cli);
    await runBatch(suite, suite.tasks, { jira: { candidate: "candidate body" } }, MODEL, deps);
    expect(seen.dirs).toEqual(["/tmp/task-1", "/tmp/task-2"]);
    expect(seen.removed).toEqual(["/tmp/task-1", "/tmp/task-2"]);
    expect(seen.compositions[0]).not.toBe(seen.compositions[1]);
    expect(seen.compositions.map((c) => c.plugins[0]?.skills?.[0]?.body)).toEqual(["candidate body", "candidate body"]);
    expect(seen.closed).toBe(2);
  });

  test("hands over the results so far after every task", async () => {
    const { suite, cli } = suiteWith([task({ id: "a" }), task({ id: "b" })]);
    const { deps } = fakeDeps(async () => ({ steps: [textStep("done")], text: "done" }), cli);
    const seen: string[][] = [];
    await runBatch(suite, suite.tasks, {}, MODEL, deps, async (so_far) => void seen.push(so_far.map((r) => r.id)));
    expect(seen).toEqual([["a"], ["a", "b"]]);
  });

  test("a task's files are written into its folder before the conversation opens", async () => {
    const { suite, cli } = suiteWith([task({ id: "a", files: { "wiki/curated/projects.md": "The shop is WEB." } }), task({ id: "b" })]);
    const { deps, seen } = fakeDeps(async () => ({ steps: [textStep("done")], text: "done" }), cli);
    const written: Array<[string, Record<string, string>]> = [];
    // An expect inside writeFiles would be caught by runTask as a task error and prove nothing:
    // the order is recorded there and asserted out here.
    const openedBeforeWriting: boolean[] = [];
    deps.writeFiles = async (dir, files) => {
      written.push([dir, files]);
      openedBeforeWriting.push(seen.dirs.includes(dir));
    };
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(written).toEqual([["/tmp/task-1", { "wiki/curated/projects.md": "The shop is WEB." }]]);
    expect(openedBeforeWriting).toEqual([false]);
    expect(seen.dirs).toEqual(["/tmp/task-1", "/tmp/task-2"]);
  });

  // Guards against a task's fixture factory running outside runTask's try, where one that throws rejects the whole batch.
  test("a task whose fixtures throw fails with the error, and the batch goes on", async () => {
    const broken = task({
      id: "a",
      fixtures: () => {
        throw new Error("no world for this task");
      },
    });
    const { suite, cli } = suiteWith([broken, task({ id: "b" })]);
    const { deps, seen } = fakeDeps(async () => ({ steps: [textStep("done")], text: "done" }), cli);
    const results = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(results.map((r) => [r.id, r.hard, r.error])).toEqual([
      ["a", 0, "no world for this task"],
      ["b", 1, undefined],
    ]);
    expect(seen.dirs).toEqual(["/tmp/task-2"]);
    expect(seen.removed).toEqual(["/tmp/task-1", "/tmp/task-2"]);
  });

  test("without a candidate the plugin keeps its own skill", async () => {
    const { suite, cli } = suiteWith([task()]);
    const { deps, seen } = fakeDeps(async () => ({ steps: [textStep("done")], text: "done" }), cli);
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(seen.compositions[0]?.plugins[0]?.skills?.[0]?.body).toBe("own body");
  });

  test("a candidate for a skill the plugin lacks fails the batch before any turn", async () => {
    const { suite, cli } = suiteWith([task()]);

    const { deps, seen } = fakeDeps(async () => ({ steps: [], text: "" }), cli);
    await expect(runBatch(suite, suite.tasks, { bitbucket: { candidate: "x" } }, MODEL, deps)).rejects.toThrow('no plugin of the suite has a "bitbucket" skill');
    expect(seen.dirs).toEqual([]);
  });
});

describe("selectTasks", () => {
  const tasks = [task({ id: "a", split: "train" }), task({ id: "b", split: "val" }), task({ id: "c", split: "test" }), task({ id: "d", split: "val" })];

  test("every task by default, in order", () => {
    expect(selectTasks(tasks, {}).map((t) => t.id)).toEqual(["a", "b", "c", "d"]);
  });

  test("the tasks of a split", () => {
    expect(selectTasks(tasks, { split: "val" }).map((t) => t.id)).toEqual(["b", "d"]);
  });

  test("the tasks named, in the order named", () => {
    expect(selectTasks(tasks, { ids: ["d", "a"] }).map((t) => t.id)).toEqual(["d", "a"]);
  });

  test("ids within a split must belong to it", () => {
    expect(() => selectTasks(tasks, { split: "val", ids: ["a"] })).toThrow('no task "a" in the val split');
  });

  test("an unknown id is an error naming it", () => {
    expect(() => selectTasks(tasks, { ids: ["zz"] })).toThrow('no task "zz"');
  });

  test("two tasks with one id are an error: results are keyed by id", () => {
    expect(() => selectTasks([task({ id: "a" }), task({ id: "a" })], {})).toThrow('two tasks have the id "a"');
  });

  test("a task id named twice is an error: results are keyed by id", () => {
    expect(() => selectTasks(tasks, { ids: ["a", "a"] })).toThrow('the task "a" is named twice');
  });

  test("a task without turns is an error naming it", () => {
    expect(() => selectTasks([task({ id: "empty", turns: [] })], {})).toThrow('the task "empty" has no turns');
  });

  test("a task whose first turn is a function is an error: there's no turn before it", () => {
    expect(() => selectTasks([task({ id: "f", turns: [(prev) => prev.answer] })], {})).toThrow(
      'the task "f" starts with a function turn, which needs a turn before it',
    );
  });

  test("a file outside the task's folder is an error naming it", () => {
    expect(() => selectTasks([task({ id: "v", files: { "../escape.md": "x" } })], {})).toThrow('the task "v" has a file outside its folder: ../escape.md');
    expect(() => selectTasks([task({ id: "w", files: { "/etc/x.md": "x" } })], {})).toThrow("outside its folder: /etc/x.md");
  });

  test("an id that isn't safe as a file name is an error", () => {
    expect(() => selectTasks([task({ id: "../x" })], {})).toThrow('the task id "../x" isn\'t safe as a file name');
  });

  // SkillOpt writes every task under predictions/<id>/ and accepts only these ids there.
  test("an id SkillOpt couldn't use as a folder is an error: over 128 characters, or with ..", () => {
    expect(() => selectTasks([task({ id: `a${"b".repeat(128)}` })], {})).toThrow("isn't safe as a file name");
    expect(() => selectTasks([task({ id: "a..b" })], {})).toThrow("isn't safe as a file name");
    expect(selectTasks([task({ id: `a${"b".repeat(127)}` })], {})).toHaveLength(1);
  });
});

describe("runBatch, the suite's plugins", () => {
  /** A bare plugin named `name`. */
  const bare = (name: string, skills: Array<{ name: string; description: string; body: string }> = []) =>
    ({ apiVersion: PLUGIN_API_VERSION, name, actsAs: "person", skills, build: () => ({}) }) as unknown as Plugin;
  const answer = async () => ({ steps: [textStep("done")], text: "done" });

  test("every plugin the suite composes reaches the conversation, in its order, a candidate in the one that has the skill", async () => {
    const suite: Suite = {
      compose: () => ({ plugins: [bare("confluence", [{ name: "confluence", description: "c", body: "own c" }]), bare("jira", [{ name: "jira", description: "j", body: "own j" }])] }),
      fixtures: [],
      tasks: [task()],
    };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await runBatch(suite, suite.tasks, { confluence: "on", jira: { candidate: "candidate" } }, MODEL, deps);
    expect(seen.compositions[0]!.plugins.map((p) => p.name)).toEqual(["confluence", "jira"]);
    expect(seen.compositions[0]!.plugins.map((p) => p.skills?.[0]?.body)).toEqual(["own c", "candidate"]);
  });

  test("a skill off is out of the plugins the conversation gets, the others kept", async () => {
    const suite: Suite = {
      compose: () => ({ plugins: [bare("confluence", [{ name: "confluence", description: "c", body: "own c" }]), bare("jira", [{ name: "jira", description: "j", body: "own j" }])] }),
      fixtures: [],
      tasks: [task()],
    };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await runBatch(suite, suite.tasks, { confluence: "on", jira: "off" }, MODEL, deps);
    expect(seen.compositions[0]!.plugins.map((p) => [p.name, (p.skills ?? []).map((s) => s.name)])).toEqual([["confluence", ["confluence"]], ["jira", []]]);
  });

  test("every conversation is opened on the model the batch runs", async () => {
    const suite: Suite = { compose: () => ({ plugins: [bare("jira")] }), fixtures: [], tasks: [task({ id: "a" }), task({ id: "b" })] };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(seen.models).toEqual([MODEL, MODEL]);
  });

  test("the checks get each skill's state in the run: on, off, or a candidate", async () => {
    const seen: Array<Record<string, string>> = [];
    const suite: Suite = {
      compose: () => ({ plugins: [bare("confluence", [{ name: "confluence", description: "c", body: "own c" }]), bare("jira", [{ name: "jira", description: "j", body: "own j" }]), bare("web")] }),
      fixtures: [],
      tasks: [task({ check: (run, e) => (seen.push(run.skills), e.answer("done")) })],
    };
    const { deps } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await runBatch(suite, suite.tasks, { confluence: "off", jira: { candidate: "x" } }, MODEL, deps);
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(seen).toEqual([{ confluence: "off", jira: "candidate" }, { confluence: "on", jira: "on" }]);
  });

  test("a suite composing no plugin is refused before any task", async () => {
    const suite: Suite = { compose: () => ({ plugins: [] }), fixtures: [], tasks: [task()] };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await expect(runBatch(suite, suite.tasks, {}, MODEL, deps)).rejects.toThrow("the suite composes no plugin");
    expect(seen.compositions).toEqual([]);
  });

  test("a suite composing two plugins with the same name is refused before any task", async () => {
    const suite: Suite = { compose: () => ({ plugins: [bare("jira"), bare("jira")] }), fixtures: [], tasks: [task()] };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await expect(runBatch(suite, suite.tasks, {}, MODEL, deps)).rejects.toThrow('the suite composes two plugins named "jira"');
    expect(seen.compositions).toEqual([]);
  });

  test("the suite is composed on the task's folder, and what its own stand-in can't answer is recorded with the CLI's misses, in order", async () => {
    let bench!: Bench;
    const suite: Suite = { compose: (b) => ((bench = b), { plugins: [bare("orders")] }), tasks: [task({ id: "a" }), task({ id: "b" })] };
    const folders: string[] = [];
    const { deps } = fakeDeps(async () => {
      folders.push(bench.dir);
      bench.miss("GET /orders?late=true");
      await bench.runCli("/usr/local/bin/jira", ["sprint", "list", "--name", "Q4 plan"]);
      return { steps: [textStep("done")], text: "done" };
    }, () => async () => ({ ok: true as const, data: null }));
    const results = await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(folders).toEqual(["/tmp/task-1", "/tmp/task-2"]);
    expect(results.map((r) => r.misses)).toEqual(Array(2).fill(["GET /orders?late=true", 'jira sprint list --name "Q4 plan"']));
  });

  test("the stores and the conversation reach the conversation opened as the suite gave them", async () => {
    const stores = { vectorIndex: { name: "v" }, conversationStore: { name: "s" }, embedding: { name: "e" } } as unknown as Partial<Composition>;
    const conversation = bare("window");
    const suite: Suite = { compose: () => ({ plugins: [bare("jira")], conversation, ...stores }), tasks: [task()] };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await runBatch(suite, suite.tasks, {}, MODEL, deps);
    expect(seen.compositions[0]).toMatchObject(stores);
    expect(seen.compositions[0]!.conversation).toBe(conversation);
    expect(seen.compositions[0]!.plugins.map((p) => p.name)).toEqual(["jira"]);
  });

  test("the conversation plugin's skill has a state like any other", async () => {
    const states: Array<Record<string, string>> = [];
    const suite: Suite = {
      compose: () => ({ plugins: [bare("jira", [{ name: "jira", description: "j", body: "j" }])], conversation: bare("context-files", [{ name: "context-files", description: "c", body: "c" }]) }),
      tasks: [task({ check: (run, e) => (states.push(run.skills), e.answer("done")) })],
    };
    const { deps, seen } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await runBatch(suite, suite.tasks, { "context-files": "off" }, MODEL, deps);
    expect(seen.compositions[0]!.conversation!.skills).toEqual([]);
    expect(states).toEqual([{ jira: "on", "context-files": "off" }]);
  });

  test("the conversation named among the plugins too is refused before any task", async () => {
    const conversation = bare("window");
    const suite: Suite = { compose: () => ({ plugins: [bare("jira"), conversation], conversation }), tasks: [task()] };
    const { deps } = fakeDeps(answer, () => async () => ({ ok: true as const, data: null }));
    await expect(runBatch(suite, suite.tasks, {}, MODEL, deps)).rejects.toThrow('the suite composes two plugins named "window"');
  });
});
