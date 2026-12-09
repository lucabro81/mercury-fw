/**
 * The steps `bun run create` takes, worked out from its command line before
 * anything runs: pack this repo's workspaces, then create the app with this
 * repo's `mfw create` on the tarballs (`--local-packages`) when it doesn't
 * exist yet (or anew with `--fresh`), or make an existing one install them
 * again with `mfw local-packages`.
 */
import { parseArgs } from "node:util";
import { join } from "node:path";

export type CreateArgs = { name: string; template?: string; packages?: string[]; from?: string; fresh: boolean };

/** What an e2e test says the app needs: its plugins and channels, as they load. */
export type TestNeeds = { plugins?: string[]; channels?: string[]; cases?: Array<{ channel?: string }> };

/** The catalog packages for `test`'s plugins and channels (`jira` is
 * `plugin-jira`, `google-chat` is `channel-google-chat`). The HTTP channel
 * isn't one: every template has it. */
export function packagesOfTest(test: TestNeeds): string[] {
  const channels = (test.channels ?? []).filter((c) => c !== "http");
  return [...(test.plugins ?? []).map((p) => `plugin-${p}`), ...channels.map((c) => `channel-${c}`)];
}

export type Step =
  | { step: "warn"; message: string }
  | { step: "pack" }
  | { step: "remove"; dir: string }
  | { step: "run"; argv: string[]; cwd: string };

/** Where the tarballs are, from the test bed's folder and from an app's (`apps/<name>`). */
const PACKS = ".packs";
const PACKS_FROM_APP = "../../.packs";

/** A comma-separated list, trimmed, empty items dropped. */
const list = (value: string): string[] =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** `bun run create`'s arguments. */
export function parseCreateArgs(argv: string[]): CreateArgs {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      template: { type: "string" },
      packages: { type: "string" },
      from: { type: "string" },
      fresh: { type: "boolean", default: false },
    },
  });
  const name = positionals[0];
  if (name === undefined || positionals.length > 1) {
    throw new Error("usage: bun run create <name> [--template <id>] [--packages a,b] [--from <test>] [--fresh]");
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`"${name}" isn't a folder name: lowercase letters, digits and dashes`);
  if (values.from !== undefined && values.packages !== undefined) {
    throw new Error("--from takes the packages from the test: leave out --packages");
  }
  return {
    name,
    ...(values.template !== undefined ? { template: values.template } : {}),
    ...(values.packages !== undefined ? { packages: list(values.packages) } : {}),
    ...(values.from !== undefined ? { from: values.from } : {}),
    fresh: values.fresh ?? false,
  };
}

/** The steps for `args`, with the packages already settled (a `--from` test
 * read by the caller), for the test bed at `root`. */
export function planCreate(args: CreateArgs, { root, exists }: { root: string; exists: boolean }): Step[] {
  const app = join(root, "apps", args.name);
  const steps: Step[] = [];
  const create = !exists || args.fresh;
  // An app that exists keeps its config: a template, packages or a test
  // given for it change nothing, which is worth saying.
  const given = args.template !== undefined || args.packages !== undefined || args.from !== undefined;
  if (exists && !args.fresh && given) {
    steps.push({ step: "warn", message: `${app} exists: its packages stay as they are (--fresh makes it anew with the ones given)` });
  }
  if (exists && args.fresh) steps.push({ step: "remove", dir: app });
  steps.push({ step: "pack" });
  if (create) {
    // minimal by default: the HTTP channel with the static auth provider,
    // whose test tokens make two users.
    const packages = args.packages !== undefined && args.packages.length > 0 ? ["--packages", args.packages.join(",")] : [];
    steps.push({
      step: "run",
      argv: ["mfw", "create", `apps/${args.name}`, "--template", args.template ?? "minimal", ...packages, "--local-packages", PACKS, "--yes"],
      cwd: root,
    });
  } else {
    steps.push({ step: "run", argv: ["mfw", "local-packages", PACKS_FROM_APP], cwd: app });
  }
  return steps;
}
