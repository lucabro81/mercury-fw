/**
 * The packages an app is made of, as `mfw create` lets a person pick them, on
 * what each package declares it needs and provides (`mercury.needs`,
 * `mercury.provides`). Ticking a package ticks what it needs when exactly one
 * package provides it; a need with several providers waits for the person to
 * pick one. A capability one package already holds keeps the other providers
 * out, except `auth`, which takes several. A package another one needs can't
 * be unticked, and what the selection ticked goes once nothing needs it. A
 * template's packages are fixed: not offered, but they hold and need like
 * the rest. No terminal here: the prompt and the flags both drive this.
 */
import type { PackageCapabilities } from "./package-capabilities.ts";

/** A package that can be picked: its catalog id and what it declares. */
export type SelectionEntry = { id: string; capabilities: PackageCapabilities };

/** The capabilities that take more than one provider. */
const SEVERAL_PROVIDERS = new Set(["auth"]);

/** The capabilities the app's config meets, not a package. */
const MET_BY_CONFIG = new Set(["embedding"]);

/** One package as the list shows it. */
export type SelectionRow = {
  id: string;
  ticked: boolean;
  /** Who ticked it: the person, or the selection for what another package needs. */
  by?: "person" | "selection";
  /** The ticked packages needing it, so it can't be unticked. */
  lockedBy: string[];
  /** The package already holding a capability it provides, so it can't be ticked. */
  disabledBy?: { capability: string; by: string };
  /** For one the selection ticked: the packages it's there for. */
  addedFor: string[];
};

/** A need nothing ticked provides, and the packages that could. */
export type UnmetNeed = { capability: string; neededBy: string[]; providers: string[] };

/** `need` as one line: who needs what, and `verb` ("add", "pick") one of the packages that could provide it, or that none of them can. */
export function describeUnmet(need: UnmetNeed, verb: string): string {
  const who = `${need.neededBy.join(", ")} ${need.neededBy.length > 1 ? "need" : "needs"} ${need.capability}`;
  return need.providers.length > 0 ? `${who}: ${verb} one of ${need.providers.join(", ")}` : `${who}, which no package that can still be added provides`;
}

export type Toggled = { ok: true } | { ok: false; reason: string };

export type Selection = {
  view(): { rows: SelectionRow[]; unmet: UnmetNeed[] };
  /** Ticks or unticks `id`, or says why it can't. */
  toggle(id: string): Toggled;
  /** Makes a package the selection ticked the person's, so it stays when what needed it goes. */
  claim(id: string): void;
  /** Ticks `ids` in order as the person; the problems, one line each, unmet needs included. */
  pick(ids: string[]): string[];
  /** The ticked packages, in the catalog's order, the template's left out. */
  chosen(): string[];
};

/**
 * A selection over `entries`, in their order, with `fixed` (a template's
 * packages) already there and not offered.
 */
export function createSelection(entries: SelectionEntry[], opts: { fixed?: string[] } = {}): Selection {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const fixed = new Set(opts.fixed ?? []);
  const ticked = new Map<string, "person" | "selection">();

  const active = () => entries.filter((e) => fixed.has(e.id) || ticked.has(e.id));
  const providers = (capability: string) => entries.filter((e) => e.capabilities.provides.includes(capability));
  const holders = (capability: string, among = active()) => among.filter((e) => e.capabilities.provides.includes(capability));

  /** Who already holds a single-provider capability `entry` would provide. */
  function disabledBy(entry: SelectionEntry): SelectionRow["disabledBy"] {
    if (fixed.has(entry.id) || ticked.has(entry.id)) return undefined;
    for (const capability of entry.capabilities.provides) {
      if (SEVERAL_PROVIDERS.has(capability)) continue;
      const holder = holders(capability)[0];
      if (holder) return { capability, by: holder.id };
    }
    return undefined;
  }

  /** The active packages that need something `entry` alone provides among them. */
  function lockedBy(entry: SelectionEntry): string[] {
    const among = active();
    return among
      .filter((other) => other.id !== entry.id)
      .filter((other) =>
        other.capabilities.needs.some((c) => entry.capabilities.provides.includes(c) && holders(c, among).every((h) => h.id === entry.id)),
      )
      .map((other) => other.id);
  }

  /** Ticks, as the selection, each need of the active packages with a single provider that can come. */
  function bringNeeds(): void {
    let changed = true;
    while (changed) {
      changed = false;
      for (const e of active()) {
        for (const capability of e.capabilities.needs) {
          if (MET_BY_CONFIG.has(capability) || holders(capability).length > 0) continue;
          const candidates = providers(capability);
          if (candidates.length === 1 && disabledBy(candidates[0]!) === undefined) {
            ticked.set(candidates[0]!.id, "selection");
            changed = true;
          }
        }
      }
    }
  }

  /** Unticks what the selection ticked and nothing needs any more. */
  function dropUnneeded(): void {
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, by] of ticked) {
        if (by === "selection" && lockedBy(byId.get(id)!).length === 0) {
          ticked.delete(id);
          changed = true;
        }
      }
    }
  }

  function toggle(id: string): Toggled {
    const entry = byId.get(id);
    if (!entry) return { ok: false, reason: `${id} isn't a package mfw create knows` };
    if (fixed.has(id)) return { ok: false, reason: `${id} is part of the template` };
    if (ticked.has(id)) {
      const locked = lockedBy(entry);
      if (locked.length > 0) return { ok: false, reason: `needed by ${locked.join(", ")}` };
      ticked.delete(id);
      dropUnneeded();
      return { ok: true };
    }
    const disabled = disabledBy(entry);
    if (disabled) return { ok: false, reason: `${disabled.by} already provides ${disabled.capability}` };
    ticked.set(id, "person");
    bringNeeds();
    return { ok: true };
  }

  function unmet(): UnmetNeed[] {
    const needs = new Map<string, string[]>();
    for (const e of active()) {
      for (const capability of e.capabilities.needs) {
        if (MET_BY_CONFIG.has(capability) || holders(capability).length > 0) continue;
        needs.set(capability, [...(needs.get(capability) ?? []), e.id]);
      }
    }
    return [...needs].map(([capability, neededBy]) => ({
      capability,
      neededBy,
      providers: providers(capability)
        .filter((p) => disabledBy(p) === undefined)
        .map((p) => p.id),
    }));
  }

  function view() {
    const rows = entries
      .filter((e) => !fixed.has(e.id))
      .map((e): SelectionRow => {
        const by = ticked.get(e.id);
        const disabled = disabledBy(e);
        return {
          id: e.id,
          ticked: by !== undefined,
          ...(by !== undefined ? { by } : {}),
          lockedBy: by === undefined ? [] : lockedBy(e),
          ...(disabled ? { disabledBy: disabled } : {}),
          addedFor: by === "selection" ? lockedBy(e) : [],
        };
      });
    return { rows, unmet: unmet() };
  }

  return {
    view,
    toggle,
    claim(id) {
      if (ticked.get(id) === "selection") ticked.set(id, "person");
    },
    pick(ids) {
      const problems: string[] = [];
      for (const id of ids) {
        if (ticked.has(id)) {
          this.claim(id);
          continue;
        }
        const result = toggle(id);
        if (!result.ok) problems.push(byId.has(id) ? `${id}: ${result.reason}` : result.reason);
      }
      for (const need of unmet()) problems.push(describeUnmet(need, "add"));
      return problems;
    },
    chosen: () => entries.filter((e) => ticked.has(e.id)).map((e) => e.id),
  };
}
