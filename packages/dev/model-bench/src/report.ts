/**
 * A batch's results task by task, as the `run` command prints them before
 * the scorecard: every task with its checks and the requests the suite's
 * stand-ins had no answer for.
 */
import type { TaskResult } from "./harness.ts";

/** The exit code of a batch: 1 when no task ran or one couldn't run (its 0
 * says nothing about the skill), 0 otherwise, whatever the tasks scored. */
export function exitCodeFor(results: TaskResult[]): number {
  return results.length === 0 || results.some((r) => r.error !== undefined) ? 1 : 0;
}

/** The lines printed for `results`, task by task; each task line says its repeat when the run had several. */
export function formatReport(results: Array<TaskResult & { repeat?: number }>): string[] {
  if (results.length === 0) return ["no tasks ran"];
  const repeated = results.some((r) => (r.repeat ?? 1) > 1);
  const lines: string[] = [];
  for (const r of results) {
    const passed = r.checks.filter((c) => c.ok).length;
    lines.push(`${r.id}${repeated ? ` #${r.repeat ?? 1}` : ""} (${r.split}, ${r.taskType}): ${r.hard === 1 ? "passed" : "FAILED"}, ${passed}/${r.checks.length} checks, ${r.seconds.toFixed(1)}s`);
    for (const c of r.checks) lines.push(`  ${c.ok ? "✓" : "✗"} ${c.label}${c.ok || c.detail === undefined ? "" : `: ${c.detail}`}`);
    for (const what of r.misses) lines.push(`  no answer for: ${what}`);
  }
  return lines;
}
