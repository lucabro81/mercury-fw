/**
 * Setups: which skills the model has in a run. Every skill of the suite's
 * plugins is on unless a setup names it; `--setup jira=off,confluence=<file>`
 * turns one off or puts a candidate in its place. Parsed from the command line
 * first, resolved against the suite's skills (and the candidates' files read)
 * before any task runs.
 */
import type { SkillState } from "./skill-override.ts";

/** A skill's state as written: on, off, or a candidate's file. */
export type WrittenState = "on" | "off" | { file: string };

/** A setup as written, by skill name; the skills not named are on. */
export type Setup = Record<string, WrittenState>;

/** One `--setup` value parsed; throws, quoting it, when it isn't one. */
function parseSetup(spec: string): Setup {
  const setup: Setup = {};
  for (const raw of spec.split(",")) {
    const item = raw.trim();
    if (item === "") throw new Error(`--setup "${spec}": an empty item`);
    const eq = item.indexOf("=");
    const name = eq === -1 ? "" : item.slice(0, eq).trim();
    const state = eq === -1 ? "" : item.slice(eq + 1).trim();
    if (name === "" || state === "") throw new Error(`--setup "${spec}": "${item}" isn't skill=state`);
    if (name in setup) throw new Error(`--setup "${spec}" names ${name} twice`);
    setup[name] = state === "on" || state === "off" ? state : { file: state };
  }
  return setup;
}

/** What a setup says, for telling two apart: the skills not on, in name order. */
const meaning = (setup: Setup) =>
  JSON.stringify(
    Object.entries(setup)
      .filter(([, state]) => state !== "on")
      .sort(([a], [b]) => a.localeCompare(b)),
  );

/** The setups `specs` (the `--setup` values) ask for, in their order; one
 * with every skill on when there are none. Throws on a value that isn't a
 * setup and on two values saying the same thing. */
export function parseSetups(specs: string[]): Setup[] {
  if (specs.length === 0) return [{}];
  const setups = specs.map(parseSetup);
  for (let i = 0; i < setups.length; i++) {
    const same = setups.findIndex((s, j) => j < i && meaning(s) === meaning(setups[i]!));
    if (same !== -1) throw new Error(`--setup "${specs[same]}" and --setup "${specs[i]}" are the same setup`);
  }
  return setups;
}

/** `setup` against the suite's `skills`: every skill's state, a candidate's
 * file read with `read` (undefined when there's no such file). Throws on a
 * skill the suite doesn't have and on a state that's no file. */
export async function resolveSetup(setup: Setup, skills: string[], read: (path: string) => Promise<string | undefined>): Promise<Record<string, SkillState>> {
  for (const name of Object.keys(setup)) {
    if (!skills.includes(name)) throw new Error(`the setup names "${name}", a skill the suite doesn't have (it has: ${skills.join(", ") || "none"})`);
  }
  const states: Record<string, SkillState> = {};
  for (const name of skills) {
    const state = setup[name] ?? "on";
    if (typeof state === "string") {
      states[name] = state;
      continue;
    }
    const candidate = await read(state.file);
    if (candidate === undefined) throw new Error(`${name}=${state.file}: not on, off or a file`);
    states[name] = { candidate };
  }
  return states;
}

/** A setup as a scorecard names it: every skill with its state, a candidate by
 * the start of its body's hash (`skills`, a run's recorded skills). */
export function setupLabel(states: Record<string, SkillState>, skills: Record<string, string>): string {
  return Object.entries(states)
    .map(([name, state]) => `${name} ${typeof state === "string" ? state : `candidate ${(skills[name] ?? "").slice(0, 8)}`}`)
    .join(", ");
}
