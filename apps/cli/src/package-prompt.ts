/**
 * The list `mfw create` adds packages from, after "Add packages?": the
 * catalog grouped as on the documentation site, each package ticked or not.
 * What happens when one is ticked is the selection's (`selection.ts`): what
 * it needs comes along, what another needs can't go, a capability one holds
 * keeps the others out. The list shows it as it happens, says why when a
 * key does nothing, and waits on Enter while a need has no provider picked.
 * Built on `@clack/core`'s prompt, drawn with `@clack/prompts`' symbols so it
 * looks like the rest of the wizard.
 */
import { Prompt } from "@clack/core";
import { limitOptions, S_BAR, S_BAR_END, S_CHECKBOX_ACTIVE, S_CHECKBOX_INACTIVE, S_CHECKBOX_SELECTED, symbol } from "@clack/prompts";
import type { Readable, Writable } from "node:stream";
import { styleText } from "node:util";
import type { Selection, SelectionRow } from "./selection.ts";

/** A group of the list: its title and its packages, in order. */
export type PromptGroup = { label: string; ids: string[] };

/** A line of the list: a group's title, or a package the cursor can stop on. */
type Line = { title: string } | { id: string };

/** The selection's unmet needs, one line each. */
function unmetLines(selection: Selection): string[] {
  return selection.view().unmet.map((n) => `${n.neededBy.join(", ")} ${n.neededBy.length > 1 ? "need" : "needs"} ${n.capability}: pick one of ${n.providers.join(", ")}`);
}

/** Why a row is the way it is, when it's worth saying. */
function hint(row: SelectionRow): string | undefined {
  if (row.lockedBy.length > 0) return `needed by ${row.lockedBy.join(", ")}`;
  if (row.disabledBy) return `${row.disabledBy.by} has ${row.disabledBy.capability}`;
  return undefined;
}

class PackagePrompt extends Prompt<string[]> {
  readonly lines: Line[];
  readonly selection: Selection;
  /** The index in `lines` the cursor is on: always a package. */
  cursor: number;
  /** What the last key couldn't do, until the next key. */
  notice = "";

  constructor(opts: { message: string; selection: Selection; groups: PromptGroup[]; input?: Readable; output?: Writable }) {
    const offered = new Set(opts.selection.view().rows.map((r) => r.id));
    const lines: Line[] = opts.groups.flatMap((g) => {
      const ids = g.ids.filter((id) => offered.has(id));
      return ids.length === 0 ? [] : [{ title: g.label }, ...ids.map((id) => ({ id }))];
    });
    super(
      {
        input: opts.input,
        output: opts.output,
        validate: () => {
          const unmet = unmetLines(opts.selection);
          return unmet.length > 0 ? `Pick a provider first: ${unmet.join("; ")}` : undefined;
        },
        render() {
          return (this as unknown as PackagePrompt).draw(opts.message);
        },
      },
      false,
    );
    this.lines = lines;
    this.selection = opts.selection;
    this.cursor = Math.max(
      0,
      lines.findIndex((l) => "id" in l),
    );
    this.value = this.selection.chosen();
    this.on("cursor", (key) => {
      this.notice = "";
      if (key === "up") this.move(-1);
      else if (key === "down") this.move(1);
      else if (key === "space") this.toggle();
    });
  }

  /** Moves the cursor to the next package in `step`'s direction, wrapping around. */
  move(step: 1 | -1): void {
    const n = this.lines.length;
    for (let i = 1; i <= n; i++) {
      const next = (this.cursor + step * i + n * n) % n;
      if ("id" in this.lines[next]!) {
        this.cursor = next;
        return;
      }
    }
  }

  /** Ticks or unticks the package under the cursor, or says why it can't. */
  toggle(): void {
    const line = this.lines[this.cursor];
    if (!line || !("id" in line)) return;
    const wasTicked = this.selection.view().rows.find((r) => r.id === line.id)?.ticked === true;
    const result = this.selection.toggle(line.id);
    if (!result.ok) this.notice = `${line.id} ${wasTicked ? "can't go" : "can't be added"}: ${result.reason}`;
    this.value = this.selection.chosen();
  }

  /** The prompt as the terminal shows it, in its state. */
  draw(message: string): string {
    const bar = styleText("gray", S_BAR);
    const head = `${styleText("gray", S_BAR)}\n${symbol(this.state)}  ${message}\n`;
    if (this.state === "submit") return `${head}${bar}  ${styleText("dim", this.value?.join(", ") || "none")}`;
    if (this.state === "cancel") return `${head}${bar}  ${styleText(["strikethrough", "dim"], this.value?.join(", ") || "none")}\n${bar}`;
    const rows = new Map(this.selection.view().rows.map((r) => [r.id, r]));
    const style = (line: Line, active: boolean): string => {
      if ("title" in line) return styleText("bold", line.title);
      const row = rows.get(line.id)!;
      const box = row.ticked ? styleText("green", S_CHECKBOX_SELECTED) : active ? styleText("cyan", S_CHECKBOX_ACTIVE) : styleText("dim", S_CHECKBOX_INACTIVE);
      const why = hint(row);
      const label = row.disabledBy ? styleText("dim", line.id) : active ? line.id : styleText(row.ticked ? "reset" : "dim", line.id);
      return `  ${box} ${label}${why ? styleText("dim", ` (${why})`) : ""}`;
    };
    const list = limitOptions({ cursor: this.cursor, options: this.lines, style, output: this.output, rowPadding: 6 });
    const top = unmetLines(this.selection).map((l) => `${bar}  ${styleText("yellow", l)}`);
    const bottom: string[] = [];
    if (this.notice) bottom.push(`${bar}  ${styleText("yellow", this.notice)}`);
    if (this.state === "error") bottom.push(`${bar}  ${styleText("yellow", this.error)}`);
    const footer = `${styleText("gray", S_BAR_END)}  ${styleText("dim", "↑/↓ to move • Space: add or remove • Enter: confirm")}`;
    return [head.trimEnd(), ...top, ...list.map((l) => `${bar}  ${l}`), ...bottom, footer].join("\n");
  }
}

/**
 * Asks which packages to add over `selection`, its offered packages under
 * `groups`' titles; resolves with the ticked ones (the template's left out),
 * or clack's cancel symbol.
 */
export function pickPackages(opts: {
  message: string;
  selection: Selection;
  groups: PromptGroup[];
  input?: Readable;
  output?: Writable;
}): Promise<string[] | symbol> {
  return new PackagePrompt(opts).prompt() as Promise<string[] | symbol>;
}
