/**
 * The pieces of a run over several combinations (suites × models, or models ×
 * setups on one suite): the file each combination's results go to, what a
 * cut-short combination still has to run, how long the rest will take, and
 * the summary table, a row per combination.
 */
import type { RunResult } from "./main.ts";
import { scorecard } from "./scorecard.ts";
import type { SkillState } from "./skill-override.ts";

/** A name made safe as a file name: anything but letters, digits, `.`, `_` and `-` made a dash. */
const safe = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, "-");

/** A setup as part of a file name: each skill with its state, a candidate by
 * the start of its body's hash (`skills`, a run's recorded skills). */
export function setupSlug(states: Record<string, SkillState>, skills: Record<string, string>): string {
  return Object.entries(states)
    .map(([name, state]) => `${name}-${typeof state === "string" ? state : `candidate-${(skills[name] ?? "").slice(0, 8)}`}`)
    .join("_");
}

/** The file name (without extension) of a combination's results. */
export function comboName(suite: string, modelKey: string, setup: string): string {
  return [suite, modelKey, setup].map(safe).join("__");
}

/** The task/repeat pairs of `ids` over `repeats` repeats that `kept` hasn't, repeat by repeat; a repeat with nothing left is left out. */
export function missingPairs(ids: string[], repeats: number, kept: RunResult[]): Array<{ repeat: number; ids: string[] }> {
  const have = new Set(kept.map((r) => `${r.id}#${r.repeat}`));
  const missing: Array<{ repeat: number; ids: string[] }> = [];
  for (let repeat = 1; repeat <= repeats; repeat++) {
    const left = ids.filter((id) => !have.has(`${id}#${repeat}`));
    if (left.length > 0) missing.push({ repeat, ids: left });
  }
  return missing;
}

/** `seconds` as hours and minutes, minutes alone, or "under a minute". */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return "under a minute";
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** `date` as `YYYYMMDD-HHMMSS`, UTC. */
export const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** One combination as the summary shows it. */
export type SummaryRow = { suite: string; model: string; setup: string; results: RunResult[] };

/** The summary table: a row per combination, in the order given. */
export function formatSummary(rows: SummaryRow[]): string[] {
  const widths = (["suite", "model", "setup"] as const).map((key, i) => Math.max(["Suite", "Model", "Setup"][i]!.length, ...rows.map((r) => r[key].length)));
  const line = (cells: string[]) => cells.join("  ");
  const header = line(["Suite".padEnd(widths[0]!), "Model".padEnd(widths[1]!), "Setup".padEnd(widths[2]!), "Success", "Always ✓", "Mixed", "Always ✗", "Time/task"]);
  return [
    header,
    ...rows.map((r) => {
      const t = scorecard(r.results).total;
      return line([
        r.suite.padEnd(widths[0]!),
        r.model.padEnd(widths[1]!),
        r.setup.padEnd(widths[2]!),
        `${Math.round(t.success * 100)}%`.padStart(7),
        String(t.always).padStart(8),
        String(t.mixed).padStart(5),
        String(t.never).padStart(8),
        `${Math.round(t.seconds)}s`.padStart(9),
      ]);
    }),
  ];
}
