/**
 * The interactive side of `mfw create`, as `npm create nuxt` asks: which
 * template; for `minimal` alone, the app's and the assistant's names, the
 * role and the remote, each with its default filled in; then "Add
 * packages?", and on yes the catalog's packages to tick (`package-prompt.ts`),
 * without the template's; then a summary to confirm. A flag that answers a
 * question skips it. Only questions: building and writing the app is
 * `main.ts`'s job.
 */
import { basename } from "node:path";
import * as p from "@clack/prompts";
import { CATALOG, CATALOG_GROUPS } from "./catalog.ts";
import type { PackageManifest } from "./manifests.ts";
import { pickPackages } from "./package-prompt.ts";
import { appNameError, resolvePackages, selectionEntries } from "./render.ts";
import type { CreateArgs } from "./args.ts";
import { createSelection } from "./selection.ts";
import { findTemplate, TEMPLATES, type Template } from "./templates.ts";

/** What `renderApp` needs apart from the manifests and the versions, and the
 * repository's origin (none when absent). */
export type Answers = {
  name: string;
  assistantName: string;
  role: string;
  template: string;
  /** Every package the app is made of: the template's and those added. */
  packages: string[];
  gitRemote?: string;
};

export const DEFAULT_ASSISTANT_NAME = "Mercury";
export const DEFAULT_ROLE = "an internal assistant";

/** The template with no other given. */
export const DEFAULT_TEMPLATE = "minimal";

/** The prompts the wizard asks with: clack's, and the package list. Tests pass their own. */
export type WizardUi = {
  intro: (title: string) => void;
  select: (opts: { message: string; options: Array<{ value: string; label: string; hint?: string }>; initialValue?: string }) => Promise<string | symbol>;
  text: (opts: { message: string; initialValue?: string; defaultValue?: string; validate?: (v: string | undefined) => string | undefined }) => Promise<string | symbol>;
  confirm: (opts: { message: string; initialValue?: boolean }) => Promise<boolean | symbol>;
  note: (message: string, title: string) => void;
  cancel: (message: string) => void;
  pickPackages: typeof pickPackages;
};

/** The real prompts. */
const CLACK: WizardUi = {
  intro: (title) => p.intro(title),
  select: (opts) => p.select(opts),
  text: (opts) => p.text(opts),
  confirm: (opts) => p.confirm(opts),
  note: (message, title) => p.note(message, title),
  cancel: (message) => p.cancel(message),
  pickPackages,
};

/** A text answer's default, filled in: Enter takes it, typing edits it. */
const prefill = (value: string) => ({ initialValue: value, defaultValue: value });

/** The answers the flags give, the template's or the defaults for the rest,
 * with what the packages need added as the list would. Throws on a template
 * there's none of or packages that don't hold together. */
export function answersFromFlags(args: CreateArgs, defaultName: string, manifests: Map<string, PackageManifest>): Answers {
  const template = templateOf(args.template ?? DEFAULT_TEMPLATE);
  return {
    name: args.name ?? defaultName,
    assistantName: args.assistantName ?? DEFAULT_ASSISTANT_NAME,
    role: args.role ?? template.role ?? DEFAULT_ROLE,
    template: template.id,
    packages: packagesOf(template, args.packages ?? [], manifests),
    ...(args.gitRemote !== undefined ? { gitRemote: args.gitRemote } : {}),
  };
}

/** The template with `id`; throws naming the valid ones. */
export function templateOf(id: string): Template {
  const template = findTemplate(id);
  if (template === undefined) throw new Error(`Unknown template "${id}" (valid: ${TEMPLATES.map((t) => t.id).join(", ")})`);
  return template;
}

/** The template's packages with `added`, and what they need; throws on what doesn't hold together. */
function packagesOf(template: Template, added: string[], manifests: Map<string, PackageManifest>): string[] {
  const { packages, problems } = resolvePackages([...template.packages, ...added], manifests);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return packages;
}

/** Asks every question the flags don't answer, for an app to be written into
 * `dir` (already in kebab case, and the app name's default), over the
 * catalog's `manifests`. Resolves to undefined when the user cancels (Ctrl+C)
 * or doesn't confirm. */
export async function askAnswers(
  args: CreateArgs,
  dir: string,
  manifests: Map<string, PackageManifest>,
  ui: WizardUi = CLACK,
): Promise<Answers | undefined> {
  const cancelled = (): undefined => {
    ui.cancel("Nothing written.");
    return undefined;
  };
  ui.intro("mfw create");
  let templateId = args.template;
  if (templateId === undefined) {
    const picked = await ui.select({
      message: "Which template?",
      options: TEMPLATES.map((t) => ({ value: t.id, label: t.id, hint: t.summary })),
      initialValue: DEFAULT_TEMPLATE,
    });
    if (typeof picked === "symbol") return cancelled();
    templateId = picked;
  }
  const template = templateOf(templateId);

  const nameDefault = args.name ?? basename(dir);
  let name = nameDefault;
  let assistantName = args.assistantName ?? DEFAULT_ASSISTANT_NAME;
  let role = args.role ?? template.role ?? DEFAULT_ROLE;
  let gitRemote = args.gitRemote;
  if (template.asks) {
    // A --name that isn't a valid app name isn't offered; then there's no
    // default, and an empty answer is rejected.
    const typedName = await ui.text({
      message: "App name",
      ...(appNameError(nameDefault) === undefined ? prefill(nameDefault) : {}),
      validate: (v) => (v ? appNameError(v) : appNameError(nameDefault)),
    });
    if (typeof typedName === "symbol") return cancelled();
    name = typedName;
    const typedAssistant = await ui.text({
      message: "Assistant name",
      ...prefill(assistantName),
      validate: (v) => (v === undefined || v === "" || v.trim() ? undefined : "The assistant needs a name"),
    });
    if (typeof typedAssistant === "symbol") return cancelled();
    assistantName = typedAssistant;
    const typedRole = await ui.text({
      message: `${assistantName} is… (completes "You are ${assistantName}, …")`,
      ...prefill(role),
      validate: (v) => (v === undefined || v === "" || v.trim() ? undefined : "The role can't be empty"),
    });
    if (typeof typedRole === "symbol") return cancelled();
    role = typedRole;
    // Asked only when there will be a repository and the flag didn't say.
    if (args.git && gitRemote === undefined) {
      const typed = await ui.text({
        message: "Git remote for origin (empty: none, add it later)",
        validate: (v) => (v?.trim().startsWith("-") ? "That's not a remote: git would read it as an option" : undefined),
      });
      if (typeof typed === "symbol") return cancelled();
      if (typed && typed.trim()) gitRemote = typed.trim();
    }
  }

  let packages: string[];
  if (args.packages !== undefined) {
    packages = packagesOf(template, args.packages, manifests);
  } else {
    const add = await ui.confirm({ message: "Add packages?", initialValue: false });
    if (typeof add === "symbol") return cancelled();
    packages = template.packages;
    if (add) {
      const selection = createSelection(selectionEntries(manifests), { fixed: template.packages });
      const groups = CATALOG_GROUPS.map((g) => ({ label: g.label, ids: CATALOG.filter((e) => e.group === g.group).map((e) => e.id) }));
      const picked = await ui.pickPackages({ message: "Packages to add (space to tick)", selection, groups });
      if (typeof picked === "symbol") return cancelled();
      packages = [...template.packages, ...(picked as string[])];
    }
  }

  const added = packages.filter((id) => !template.packages.includes(id));
  ui.note(
    [
      `App: ${name}`,
      `Template: ${template.id}`,
      ...(added.length > 0 ? [`Added: ${added.join(", ")}`] : []),
      `Assistant: You are ${assistantName}, ${role}.`,
      ...(args.git ? [`Origin: ${gitRemote ?? "none"}`] : []),
    ].join("\n"),
    "Summary",
  );
  const ok = await ui.confirm({ message: `Create it in ${dir}?` });
  if (typeof ok === "symbol" || !ok) return cancelled();
  return { name, assistantName, role, template: template.id, packages, ...(gitRemote !== undefined ? { gitRemote } : {}) };
}

