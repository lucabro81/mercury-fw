/**
 * `mfw create`'s answers as the command line gives them: the target folder
 * plus what can be given as flags, either to skip the wizard (`--yes`) or to
 * pre-fill it. The command line itself is parsed in `program.ts`; no
 * validation of the answers here: `renderApp` owns that, so the wizard and the
 * flags go through the same checks.
 */

/** What the command line says. An answer left out is asked by the wizard, or
 * takes its default with `yes`. */
export type CreateArgs = {
  dir: string;
  name?: string;
  assistantName?: string;
  role?: string;
  /** The template the app begins from: its packages, and its role unless `role` says otherwise. */
  template?: string;
  /** Catalog ids added to the template's packages; given, the wizard doesn't ask for more. */
  packages?: string[];
  /** The repository's origin, taken as typed. */
  gitRemote?: string;
  /** A folder of packed tarballs the app installs instead of the registry's packages. */
  localPackages?: string;
  yes: boolean;
  /** Run `bun install` after writing (`--no-install` turns it off). */
  install: boolean;
  /** Create the repository with a first commit (`--no-git` turns it off). */
  git: boolean;
};

/** `create`'s options as commander hands them over. */
export type CreateOptions = {
  name?: string;
  assistantName?: string;
  role?: string;
  template?: string;
  packages?: string;
  gitRemote?: string;
  localPackages?: string;
  yes?: boolean;
  install?: boolean;
  git?: boolean;
};

/** A comma-separated list, trimmed, empty items dropped. */
const list = (value: string): string[] =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** The answers in `folder` and `opts`, with only what was actually given. */
export function toCreateArgs(folder: string, opts: CreateOptions): CreateArgs {
  const args: CreateArgs = { dir: folder, yes: opts.yes ?? false, install: opts.install ?? true, git: opts.git ?? true };
  if (opts.name !== undefined) args.name = opts.name;
  if (opts.assistantName !== undefined) args.assistantName = opts.assistantName;
  if (opts.role !== undefined) args.role = opts.role;
  if (opts.template !== undefined && opts.template.trim() !== "") args.template = opts.template.trim();
  if (opts.packages !== undefined) args.packages = list(opts.packages);
  if (opts.localPackages !== undefined) args.localPackages = opts.localPackages;
  // Blank is none, as in the wizard.
  if (opts.gitRemote !== undefined && opts.gitRemote.trim() !== "") args.gitRemote = opts.gitRemote.trim();
  return args;
}
