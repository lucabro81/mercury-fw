/**
 * `mfw bench compare`: how two runs of the same suite differ, when exactly
 * one thing differs between them, the model or the skills (or nothing: an A/A
 * comparison, the noise alone). It describes, it doesn't rank: the two cards
 * side by side, then how many points of tasks B solves more or fewer than A
 * by the procedure in the README's "Measuring a difference" (a task's score is
 * the fraction of its repeats that passed; the difference is the mean of the
 * per-task differences; its one-sided 95% bounds come from a bootstrap over
 * tasks, seeded, so the same files give the same answer), the difference per
 * task type, and the tasks that changed box.
 */
import { conditionsDiffer, weightsSaid } from "./conditions.ts";
import type { RunConditions } from "./conditions.ts";
import type { RunFile, RunResult } from "./main.ts";
import { scorecard, type ScoreRow } from "./scorecard.ts";
import { bootstrapMeans, mulberry32 } from "./stats.ts";

/** What B does against A: solves more tasks, fewer, or can't be told apart from A. */
export type Verdict = "more" | "not distinguishable" | "fewer";

/** What differs between the two runs. */
export type Variable = "model" | "skills" | "none";

/** A task's box by its repeats. */
export type Box = "always ✓" | "mixed" | "always ✗";

export type Comparison = {
  /** The suite both runs are of. */
  suite: string;
  variable: Variable;
  /** What A and B are, by what differs. */
  labels: { a: string; b: string };
  /** The tasks both runs have, the ones compared. */
  tasks: number;
  /** The most repeats a task has in each run. */
  repeats: { a: number; b: number };
  /** The fewest and the most repeats a task has in each run: equal everywhere in a whole run. */
  repeatRange: { a: [number, number]; b: [number, number] };
  /** The mean per-task difference, B minus A (a fraction: 0.05 is 5 points). */
  gain: number;
  /** The one-sided 95% bounds of the difference. */
  lower: number;
  upper: number;
  verdict: Verdict;
  /** The two cards on the tasks in common, per type and in total. */
  cards: { a: { rows: ScoreRow[]; total: ScoreRow }; b: { rows: ScoreRow[]; total: ScoreRow } };
  byType: Array<{ taskType: string; tasks: number; gain: number }>;
  /** The tasks whose box changed from A to B, in A's order. */
  boxChanges: Array<{ id: string; taskType: string; from: Box; to: Box }>;
  /** Whether the variable is a skill's body against another (a trained candidate), where only the test split can judge. */
  candidateSkill: boolean;
  /** Whether every compared task is in the test split. */
  onlyTest: boolean;
  /** Tasks only one run has, left out. */
  missing: { a: string[]; b: string[] };
  /** Results of tasks that couldn't run, counted as failures. */
  errors: { a: number; b: number };
};

type TaskScore = { taskType: string; split: string; score: number; repeats: number; box: Box };

/** Each task's score in `results`: the fraction of its repeats that passed, in the order the tasks first appear. */
function scores(results: RunResult[]): Map<string, TaskScore> {
  const byTask = new Map<string, { taskType: string; split: string; passed: number; runs: number }>();
  for (const r of results) {
    const t = byTask.get(r.id) ?? { taskType: r.taskType, split: r.split, passed: 0, runs: 0 };
    t.passed += r.hard;
    t.runs++;
    byTask.set(r.id, t);
  }
  return new Map(
    [...byTask].map(([id, t]) => [id, { taskType: t.taskType, split: t.split, score: t.passed / t.runs, repeats: t.runs, box: t.passed === t.runs ? "always ✓" : t.passed === 0 ? "always ✗" : "mixed" }]),
  );
}

const CODE = ["commit", "clean", "suite", "data"];
const MODEL = ["model", "provider", "endpoint", "settings", "quantization", "weights"];

/** The model as a label: its key, its name, its quantization and weights, those known. */
const modelLabel = (c: RunConditions) => `${c.modelKey} (${[c.model, ...weightsSaid(c)].join(", ")})`;

/** The skills as a label: each `off`, or by the start of its body's hash. */
const skillsLabel = (c: RunConditions) =>
  Object.entries(c.skills)
    .map(([name, state]) => `${name} ${state === "off" ? "off" : state.slice(0, 8)}`)
    .join(", ");

/** `a` against `b`. Throws when either has no conditions, when they weren't
 * made on the same code and suite, when they differ in both the model and the
 * skills, or when they share no task. */
export function compareRuns(a: RunFile, b: RunFile, { resamples = 10000, seed = 246 } = {}): Comparison {
  if (a.conditions === null || b.conditions === null) {
    throw new Error("a run has no conditions: it was cut short before they were taken, or it was written by an older bench");
  }
  if (a.conditions.commit === "" || b.conditions.commit === "") {
    throw new Error("a run was made without a commit, so nothing says which code ran: commit the app, then run again");
  }
  if (!a.conditions.clean || !b.conditions.clean) {
    throw new Error("a run was made on a tree with uncommitted changes, so its commit isn't the code that ran: commit, then run again");
  }
  const differ: string[] = conditionsDiffer(a.conditions, b.conditions);
  const code = differ.filter((d) => CODE.includes(d));
  if (code.length > 0) throw new Error(`the runs weren't made on the same code and suite (${code.join(", ")}): their difference could come from anything`);
  const modelDiffers = differ.some((d) => MODEL.includes(d));
  const skillNames = [...new Set([...Object.keys(a.conditions.skills), ...Object.keys(b.conditions.skills)])];
  const changedSkills = skillNames.filter((name) => a.conditions!.skills[name] !== b.conditions!.skills[name]);
  if (modelDiffers && changedSkills.length > 0) throw new Error("the runs differ in the model and in the skills: compare runs that differ in one of them only");
  const variable: Variable = modelDiffers ? "model" : changedSkills.length > 0 ? "skills" : "none";
  const label = variable === "skills" ? skillsLabel : modelLabel;

  const sa = scores(a.results);
  const sb = scores(b.results);
  const common = [...sa.keys()].filter((id) => sb.has(id));
  if (common.length === 0) throw new Error("the runs have no task in common");

  const diffs = common.map((id) => sb.get(id)!.score - sa.get(id)!.score);
  const gain = diffs.reduce((x, y) => x + y, 0) / diffs.length;
  const means = bootstrapMeans(diffs, resamples, mulberry32(seed));
  const lower = means[Math.floor(0.05 * resamples)]!;
  const upper = means[Math.ceil(0.95 * resamples) - 1]!;

  const types = new Map<string, number[]>();
  common.forEach((id, i) => types.set(sa.get(id)!.taskType, [...(types.get(sa.get(id)!.taskType) ?? []), diffs[i]!]));
  const inCommon = (results: RunResult[]) => results.filter((r) => common.includes(r.id));
  const card = (results: RunResult[]) => {
    const { rows, total } = scorecard(inCommon(results));
    return { rows, total };
  };
  const range = (s: Map<string, TaskScore>): [number, number] => [Math.min(...common.map((id) => s.get(id)!.repeats)), Math.max(...common.map((id) => s.get(id)!.repeats))];
  return {
    suite: a.conditions.suite,
    variable,
    labels: { a: label(a.conditions), b: label(b.conditions) },
    tasks: common.length,
    repeats: { a: range(sa)[1], b: range(sb)[1] },
    repeatRange: { a: range(sa), b: range(sb) },
    gain,
    lower,
    upper,
    verdict: lower > 0 ? "more" : upper < 0 ? "fewer" : "not distinguishable",
    cards: { a: card(a.results), b: card(b.results) },
    byType: [...types].sort(([x], [y]) => x.localeCompare(y)).map(([taskType, d]) => ({ taskType, tasks: d.length, gain: d.reduce((x, y) => x + y, 0) / d.length })),
    boxChanges: common.filter((id) => sa.get(id)!.box !== sb.get(id)!.box).map((id) => ({ id, taskType: sa.get(id)!.taskType, from: sa.get(id)!.box, to: sb.get(id)!.box })),
    candidateSkill: variable === "skills" && changedSkills.every((name) => a.conditions!.skills[name] !== "off" && b.conditions!.skills[name] !== "off"),
    onlyTest: common.every((id) => sa.get(id)!.split === "test"),
    missing: { a: [...sa.keys()].filter((id) => !sb.has(id)), b: [...sb.keys()].filter((id) => !sa.has(id)) },
    errors: { a: a.results.filter((r) => r.error !== undefined).length, b: b.results.filter((r) => r.error !== undefined).length },
  };
}

/** A fraction as signed points, one decimal. */
const points = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}`;
const percent = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The two cards side by side, per type and in total. */
function sideBySide(c: Comparison): string[] {
  const width = Math.max(5, ...c.cards.a.rows.map((r) => r.taskType.length));
  const line = (cells: string[]) => cells.join("  ");
  const boxes = (r: ScoreRow) => `${r.always}/${r.mixed}/${r.never}`;
  const header = line(["Type".padEnd(width), "Tasks", "A success", "A ✓/~/✗", "B success", "B ✓/~/✗"]);
  const row = (a: ScoreRow, b: ScoreRow) =>
    line([a.taskType.padEnd(width), String(a.tasks).padStart(5), percent(a.success).padStart(9), boxes(a).padStart(7), percent(b.success).padStart(9), boxes(b).padStart(7)]);
  return [header, ...c.cards.a.rows.map((r, i) => row(r, c.cards.b.rows[i]!)), "─".repeat(header.length), row(c.cards.a.total, c.cards.b.total)];
}

/** The comparison as the lines `compare` prints. */
export function formatComparison(c: Comparison): string[] {
  const scope = c.variable === "model" ? "with the same setup" : c.variable === "skills" ? "on the same model" : "with the same model and skills";
  const bounds = `95% bounds ${points(c.lower)} to ${points(c.upper)}`;
  const verdict =
    c.verdict === "more"
      ? `On the ${c.suite} suite, ${scope}: B solves ${(c.gain * 100).toFixed(1)} points more than A, at least ${points(c.lower)} (${bounds}): beyond the noise`
      : c.verdict === "fewer"
        ? `On the ${c.suite} suite, ${scope}: B solves ${(-c.gain * 100).toFixed(1)} points fewer than A, at least ${(-c.upper * 100).toFixed(1)} (${bounds}): beyond the noise`
        : `On the ${c.suite} suite, ${scope}: A and B can't be told apart, B ${points(c.gain)} points (${bounds}), within the noise`;
  const lines = [
    `A = ${c.labels.a} · B = ${c.labels.b}`,
    `${plural(c.tasks, "task")} in common, ${plural(c.repeats.a, "repeat")} a task in A, ${c.repeats.b} in B`,
    "",
    ...sideBySide(c),
    "",
    verdict,
    `by task type, B against A: ${c.byType.map((t) => `${t.taskType} ${points(t.gain)} points (${plural(t.tasks, "task")})`).join(", ")}`,
  ];
  for (const t of c.boxChanges) lines.push(`changed box: ${t.id} (${t.taskType}) ${t.from} → ${t.to}`);
  if (c.missing.a.length > 0) lines.push(`left out, only in A: ${c.missing.a.join(", ")}`);
  if (c.missing.b.length > 0) lines.push(`left out, only in B: ${c.missing.b.join(", ")}`);
  const [aMin, aMax] = c.repeatRange.a;
  const [bMin, bMax] = c.repeatRange.b;
  if (new Set([aMin, aMax, bMin, bMax]).size > 1) {
    const span = (min: number, max: number) => (min === max ? `${min}` : `${min} to ${max}`);
    lines.push(`warning: tasks were run a different number of times (A ${span(aMin, aMax)}, B ${span(bMin, bMax)}): a run cut short weighs its tasks unevenly`);
  }
  if (c.tasks < 30) lines.push(`warning: only ${plural(c.tasks, "task")} in common: fewer than 30 can't tell a difference from noise, whatever the bounds say`);
  if (c.candidateSkill && !c.onlyTest) lines.push("warning: not every task is in the test split, where a trained skill must be judged");
  if (c.variable === "none") lines.push("note: both runs had the same model and skills (an A/A comparison: it shows the noise)");
  if (c.errors.a + c.errors.b > 0) lines.push(`warning: ${plural(c.errors.a, "result")} couldn't run in A and ${c.errors.b} in B, counted as failures`);
  return lines;
}
