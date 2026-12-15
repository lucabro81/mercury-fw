/**
 * Puts a setup's skills in a suite's plugins: a candidate's body in place of
 * the skill's own (the name and description stay the plugin's, since the
 * description decides whether the model loads the skill at all and changing
 * it is another experiment), or the skill taken out.
 */
import { parseSkill, type Plugin } from "@mercury-fw/plugin-types";

/** The body in `candidate` (line endings made `\n`): the text itself, or the
 * body of a whole `SKILL.md` whose frontmatter must be the skill's own. */
function bodyOf(raw: string, skill: { name: string; description: string }): string {
  const candidate = raw.replace(/\r\n/g, "\n");
  if (!candidate.startsWith("---\n")) return candidate;
  const parsed = parseSkill(candidate);
  if (parsed.name !== skill.name) throw new Error(`the candidate is the "${parsed.name}" skill, not "${skill.name}"`);
  if (parsed.description !== skill.description) throw new Error(`the candidate's description differs from the ${skill.name} skill's`);
  return parsed.body;
}

/** `plugin` with its `skillName` skill's body replaced by `candidate`'s; the
 * plugin itself unchanged when `candidate` is undefined. Throws when the
 * plugin has no such skill. Never changes the plugin it's given. */
export function withSkill(plugin: Plugin, skillName: string, candidate: string | undefined): Plugin {
  const skills = plugin.skills ?? [];
  const skill = skills.find((s) => s.name === skillName);
  if (!skill) {
    throw new Error(`the ${plugin.name} plugin has no "${skillName}" skill (it has: ${skills.map((s) => s.name).join(", ") || "none"})`);
  }
  if (candidate === undefined) return plugin;
  const body = bodyOf(candidate, skill);
  return { ...plugin, skills: skills.map((s) => (s === skill ? { ...s, body } : s)) };
}

/** `plugin` without its `skillName` skill, everything else kept. Never changes the plugin it's given. */
export function withoutSkill(plugin: Plugin, skillName: string): Plugin {
  return { ...plugin, skills: (plugin.skills ?? []).filter((s) => s.name !== skillName) };
}

/** A skill's state in a run: its own body, out of the plugin, or a candidate's (a body, or a whole `SKILL.md`). */
export type SkillState = "on" | "off" | { candidate: string };

/** Every skill name of `plugins`, in their order. */
export const skillNames = (plugins: Plugin[]) => plugins.flatMap((p) => (p.skills ?? []).map((s) => s.name));

/** `plugins` with the `skillName` skill in `state` in the plugin that has it,
 * the others as given. Throws when no plugin has the skill. */
export function withSkillIn(plugins: Plugin[], skillName: string, state: SkillState): Plugin[] {
  const owner = plugins.find((p) => (p.skills ?? []).some((s) => s.name === skillName));
  if (!owner) {
    throw new Error(`no plugin of the suite has a "${skillName}" skill (they have: ${skillNames(plugins).join(", ") || "none"})`);
  }
  if (state === "on") return plugins;
  const changed = state === "off" ? withoutSkill(owner, skillName) : withSkill(owner, skillName, state.candidate);
  return plugins.map((p) => (p === owner ? changed : p));
}

/** The name of the one skill `plugins` have; throws when they have none or several. */
export function soleSkill(plugins: Plugin[]): string {
  const names = skillNames(plugins);
  if (names.length === 0) throw new Error("the suite's plugins have no skill");
  if (names.length > 1) throw new Error(`the suite's plugins have several skills (${names.join(", ")}): name one with --skill`);
  return names[0]!;
}
