/**
 * A run's scorecard: how a model did on a suite, readable on its own. Each
 * task falls in one box by its repeats (always passed, mixed, never passed),
 * and the table gives, per task type and in total, the success rate with its
 * 95% interval (a bootstrap over tasks), the boxes, the soft score and the
 * time a task took; then the unstable and never-solved tasks, whether the run
 * can be trusted at all (requests the stand-ins had no answer for, tasks that couldn't
 * run), and a legend, so the card means the same thing wherever it's pasted.
 */
import { weightsSaid, type RunConditions } from "./conditions.ts";
import type { RunResult } from "./main.ts";
import { bootstrapMeans, mulberry32 } from "./stats.ts";

/** One line of the table: a task type, or the total. */
export type ScoreRow = {
  taskType: string;
  tasks: number;
  /** The mean of the tasks' pass rates (each the fraction of its repeats that passed). */
  success: number;
  /** The two-sided 95% interval of `success`, from a bootstrap over the tasks. */
  lower: number;
  upper: number;
  /** Tasks that passed in every repeat, in some, in none. */
  always: number;
  mixed: number;
  never: number;
  /** The mean soft score of every result. */
  soft: number;
  /** The mean seconds of every result. */
  seconds: number;
};

export type Scorecard = {
  rows: ScoreRow[];
  total: ScoreRow;
  /** The most repeats a task had. */
  repeats: number;
  /** The tasks that passed in some repeats only, in the run's order. */
  unstable: Array<{ id: string; passes: number; runs: number }>;
  /** The tasks that never passed, in the run's order. */
  neverSolved: string[];
  /** Requests the suite's stand-ins had no answer for, over every result. */
  misses: number;
  /** Results of tasks that couldn't run. */
  errors: number;
};

type TaskTally = { id: string; taskType: string; passes: number; runs: number };

const RESAMPLES = 10000;
const SEED = 430;

/** The row of `taskType` over `tasks` and their `results`. */
function row(taskType: string, tasks: TaskTally[], results: RunResult[]): ScoreRow {
  const rates = tasks.map((t) => t.passes / t.runs);
  const means = bootstrapMeans(rates, RESAMPLES, mulberry32(SEED));
  return {
    taskType,
    tasks: tasks.length,
    success: rates.reduce((a, b) => a + b, 0) / rates.length,
    lower: means[Math.floor(0.025 * RESAMPLES)]!,
    upper: means[Math.ceil(0.975 * RESAMPLES) - 1]!,
    always: tasks.filter((t) => t.passes === t.runs).length,
    mixed: tasks.filter((t) => t.passes > 0 && t.passes < t.runs).length,
    never: tasks.filter((t) => t.passes === 0).length,
    soft: results.reduce((sum, r) => sum + r.soft, 0) / results.length,
    seconds: results.reduce((sum, r) => sum + r.seconds, 0) / results.length,
  };
}

/** The scorecard of `results` (at least one). */
export function scorecard(results: RunResult[]): Scorecard {
  const byTask = new Map<string, TaskTally>();
  for (const r of results) {
    const t = byTask.get(r.id) ?? { id: r.id, taskType: r.taskType, passes: 0, runs: 0 };
    t.passes += r.hard;
    t.runs++;
    byTask.set(r.id, t);
  }
  const tasks = [...byTask.values()];
  const types = [...new Set(tasks.map((t) => t.taskType))].sort((a, b) => a.localeCompare(b));
  return {
    rows: types.map((type) => row(type, tasks.filter((t) => t.taskType === type), results.filter((r) => r.taskType === type))),
    total: row("Total", tasks, results),
    repeats: Math.max(...tasks.map((t) => t.runs)),
    unstable: tasks.filter((t) => t.passes > 0 && t.passes < t.runs).map(({ id, passes, runs }) => ({ id, passes, runs })),
    neverSolved: tasks.filter((t) => t.passes === 0).map((t) => t.id),
    misses: results.reduce((sum, r) => sum + r.misses.length, 0),
    errors: results.filter((r) => r.error !== undefined).length,
  };
}

/** What `formatScorecard` prints: the run's suite, its setup's label, its conditions and results. */
export type ScorecardInput = { suite: string; setup: string; conditions: RunConditions; results: RunResult[] };

const percent = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** A list cut at five, with how many more. */
function capped(items: string[]): string {
  return items.length <= 5 ? items.join(", ") : `${items.slice(0, 5).join(", ")} … and ${items.length - 5} more`;
}

/** The model's line: key, name, quantization and weights, think and sampling. */
function modelLine(c: RunConditions): string {
  const s = c.settings ?? {};
  const sampling = (["temperature", "topP", "topK"] as const).filter((k) => s[k] !== undefined).map((k) => `${k} ${s[k]}`);
  const known = weightsSaid(c);
  const details = [...(known.length > 0 ? known : ["quantization unknown"]), `think ${s.think === false ? "off" : "on"}`, ...(sampling.length > 0 ? sampling : ["default sampling"])];
  return `${c.modelKey} = ${c.model} (${details.join(", ")})`;
}

/** The scorecard as the lines a run prints. */
export function formatScorecard({ suite, setup, conditions, results }: ScorecardInput): string[] {
  if (results.length === 0) return ["no tasks ran"];
  const card = scorecard(results);
  const width = Math.max(5, ...card.rows.map((r) => r.taskType.length));
  const line = (cells: string[]) => cells.join("  ");
  const header = line(["Type".padEnd(width), "Tasks", "Success".padEnd(14), "Always ✓", "Mixed", "Always ✗", "Soft", "Time/task"]);
  const format = (r: ScoreRow) =>
    line([
      r.taskType.padEnd(width),
      String(r.tasks).padStart(5),
      `${percent(r.success)} [${Math.round(r.lower * 100)}–${Math.round(r.upper * 100)}]`.padEnd(14),
      String(r.always).padStart(8),
      String(r.mixed).padStart(5),
      String(r.never).padStart(8),
      percent(r.soft).padStart(4),
      `${Math.round(r.seconds)}s`.padStart(9),
    ]);
  const lines = [
    `Suite ${suite} · ${modelLine(conditions)}`,
    `Skills: ${setup} · ${plural(card.total.tasks, "task")} × ${plural(card.repeats, "repeat")} · ${conditions.commit === "" ? "no commit" : `commit ${conditions.commit.slice(0, 7)}`}`,
    "",
    header,
    ...card.rows.map(format),
    "─".repeat(header.length),
    format(card.total),
    "",
  ];
  if (card.unstable.length > 0) lines.push(`Unstable (mixed): ${capped(card.unstable.map((u) => `${u.id} (${u.passes}/${u.runs})`))}`);
  if (card.neverSolved.length > 0) lines.push(`Never solved: ${capped(card.neverSolved)}`);
  const validity = `Validity: ${plural(card.misses, "request")} without an answer · ${plural(card.errors, "task")} that couldn't run`;
  lines.push(card.misses + card.errors > 0 ? `${validity}: the scores say as much about the suite or the endpoint as about the model` : validity);
  lines.push(
    "",
    "Success   tasks solved whole (every check), mean over repeats, [95% interval]",
    "Always ✓  solved in every repeat: strong and reliable",
    `Mixed     solved in some repeats only: capable but unstable${card.repeats < 2 ? " (needs --repeat 2 or more)" : ""}`,
    "Always ✗  never solved",
    "Soft      share of checks passed: high with a low Success = close but wrong; comparable within a suite only",
  );
  return lines;
}
