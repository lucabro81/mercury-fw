#!/usr/bin/env bun
/**
 * Maintenance CLI for the wiki vault — runs INSIDE the Mercury container
 * (the vault is a Docker named volume, not a host path): `mfw vault`, which
 * this package declares (`mercury.commands` in its package.json), runs it in
 * a one-off container, and on the host for its help (commander parses and
 * checks the command line before the vault is opened). Thin argv wrapper around
 * functions that already exist and are already tested (`wiki-note.ts`,
 * `vault-init.ts`) — no new write/read logic here, only routing.
 *
 * Deliberately does NOT expose `writeInferredNote` — that writer is
 * reserved exclusively for a deterministic, mechanical consolidation
 * process (see its own docstring in `wiki-note.ts`); a manual CLI writing
 * "agent-sourced" notes by hand would defeat that guarantee.
 *
 * `write-raw` has no `--author`/frontmatter options, unlike `write-curated`
 * — raw/ content is verbatim, un-triaged material (a pasted README, notes),
 * and its provenance is recovered from git history rather than a
 * schema field. The nightly self-review job (`self-review-tools.ts`) is
 * the only thing that reads raw/ back to triage it into curated/.
 *
 * `review` lists and decides the entries the nightly passes leave in
 * `review/` (`review-entries.ts`); `lock`/`unlock` set a curated doc's
 * `locked` (`updateNoteFrontmatter`), never a learned standard's, which only
 * the wiki's `locked` paths lock. `write-raw` refuses an entry over the
 * triage's limit (`raw-limit.ts`).
 *
 * `list`/`read`/`grep` intentionally bypass the per-person scoping in
 * `vault-access.ts`: that scoping exists to isolate what each
 * person (and the model on their behalf) can see; a maintainer running this
 * CLI is the operator, so these walk the whole vault, and only the vault.
 */
import { resolve, sep } from "node:path";
import { Command } from "commander";
import { initVault } from "./vault-init.ts";
import { RAW_MAX_BYTES, rawEntryOverLimit } from "./raw-limit.ts";
import { decideReview, listReviews, readReview } from "./review-entries.ts";
import { readNote, updateNoteFrontmatter, withNoteType, writeCuratedNote, writeRawEntry } from "./wiki-note.ts";

/** The help's closing paragraph: mfw runs `vault` from inside an app. */
const INSIDE_AN_APP = "\nRun it from the app's folder or any folder under it (the one holding mercury.config.ts).";

async function readStdin(): Promise<string> {
  return await Bun.stdin.text();
}

/** The vault at WIKI_VAULT_PATH, set up the first time; exits 1 without it. */
async function openVault(): Promise<string> {
  const vaultPath = process.env.WIKI_VAULT_PATH;
  if (!vaultPath) {
    console.error("WIKI_VAULT_PATH is not set");
    process.exit(1);
  }
  await initVault(vaultPath);
  return vaultPath;
}

async function writeCurated(vaultRelativePath: string, author: string | undefined): Promise<void> {
  if (!vaultRelativePath.startsWith("curated/")) {
    console.error(`path must start with "curated/" (got "${vaultRelativePath}") — see \`list\` for real examples`);
    process.exit(1);
  }
  const vaultPath = await openVault();
  const curatedRelativePath = vaultRelativePath.slice("curated/".length);
  const body = await readStdin();
  if (!body.trim()) {
    console.error("empty body on stdin — nothing to write");
    process.exit(1);
  }
  await writeCuratedNote(
    vaultPath,
    curatedRelativePath,
    { author, last_updated: new Date().toISOString().slice(0, 10) },
    body.trimEnd(),
  );
  console.log(`wrote ${vaultRelativePath}`);
}

async function writeRaw(vaultRelativePath: string): Promise<void> {
  if (!vaultRelativePath.startsWith("raw/")) {
    console.error(`path must start with "raw/" (got "${vaultRelativePath}")`);
    process.exit(1);
  }
  const vaultPath = await openVault();
  const rawRelativePath = vaultRelativePath.slice("raw/".length);
  const body = await readStdin();
  if (!body.trim()) {
    console.error("empty body on stdin — nothing to write");
    process.exit(1);
  }
  const entry = body.trimEnd();
  // Measured as it lands in raw/, with the final newline writeRawEntry adds: what the triage measures.
  if (rawEntryOverLimit(`${entry}\n`)) {
    const size = Buffer.byteLength(`${entry}\n`, "utf-8");
    console.error(
      `${vaultRelativePath} is over the raw/ limit (${size} bytes, the limit is ${RAW_MAX_BYTES}): the nightly review triages only smaller entries`,
    );
    process.exit(1);
  }
  await writeRawEntry(vaultPath, rawRelativePath, entry);
  console.log(`wrote ${vaultRelativePath}`);
}

async function read(relativePath: string): Promise<void> {
  const vaultPath = await openVault();
  const vaultRoot = resolve(vaultPath);
  const target = resolve(vaultRoot, relativePath);
  if (!target.startsWith(vaultRoot + sep)) {
    console.error(`not a path in the vault: ${relativePath}`);
    process.exit(1);
  }
  const note = Bun.file(target);
  if (!(await note.exists())) {
    console.error(`no note at ${relativePath} (mfw vault list shows them)`);
    process.exit(1);
  }
  console.log(await note.text());
}

async function list(): Promise<void> {
  const vaultPath = await openVault();
  const glob = new Bun.Glob("**/*.md");
  for await (const file of glob.scan({ cwd: vaultPath })) {
    console.log(file);
  }
}

async function grep(pattern: string): Promise<void> {
  const vaultPath = await openVault();
  const regex = new RegExp(pattern, "i");
  const glob = new Bun.Glob("**/*.md");
  for await (const file of glob.scan({ cwd: vaultPath })) {
    const content = await Bun.file(`${vaultPath}/${file}`).text();
    content.split("\n").forEach((line, i) => {
      if (regex.test(line)) {
        console.log(`${file}:${i + 1}:${line}`);
      }
    });
  }
}

async function reviewList(): Promise<void> {
  const vaultPath = await openVault();
  const entries = await listReviews(vaultPath);
  if (entries.length === 0) console.log("no review entries");
  for (const e of entries) console.log(`${e.id}  ${e.kind}  ${e.note}  ${e.opened_at}`);
}

async function review(sub: "show" | "accept" | "reject", id: string): Promise<void> {
  const vaultPath = await openVault();
  const entry = await readReview(vaultPath, id);
  if (entry === null) {
    console.error(`no review entry ${id} (mfw vault review list shows them)`);
    process.exit(1);
  }
  if (sub === "show") {
    const lines = [`note: ${entry.note}`, `kind: ${entry.kind}`, `opened: ${entry.opened_at}`, `evidence: ${entry.evidence.join(", ")}`, "", entry.reason];
    if (entry.proposed !== undefined) lines.push("", "proposed:", "", entry.proposed);
    console.log(lines.join("\n"));
    return;
  }
  const { note, outcome } = await decideReview(vaultPath, id, sub, new Date().toISOString());
  console.log(`${sub === "accept" ? "accepted" : "rejected"} ${id}: ${note} ${outcome === "note-gone" ? "was already gone" : outcome}`);
}

async function setLocked(command: "lock" | "unlock", path: string): Promise<void> {
  if (!path.startsWith("curated/")) {
    console.error("only a curated doc is locked here (curated/…); a person locks their own notes");
    process.exit(1);
  }
  const vaultPath = await openVault();
  const note = await readNote(vaultPath, path).catch(() => null);
  if (note === null) {
    console.error(`no note at ${path} (mfw vault list shows them)`);
    process.exit(1);
  }
  if (withNoteType(path, note.frontmatter).type !== "curated") {
    console.error(`${path} is the consolidation's (a learned standard): lock it with the wiki's locked paths instead`);
    process.exit(1);
  }
  await updateNoteFrontmatter(
    vaultPath,
    path,
    ({ locked: _locked, ...rest }) => (command === "lock" ? { ...rest, locked: true } : rest),
    `${command}: ${path}`,
  );
  console.log(`${command}ed ${path}`);
}

const program = new Command("mfw vault")
  .description(
    "Maintains the wiki vault, in a one-off container on the vault's volume. Paths are vault-relative, as mfw vault list prints them (curated/…, raw/…).",
  )
  .helpCommand(false)
  .addHelpText("after", INSIDE_AN_APP);
program.command("list").summary("every note").description("Lists every note.").action(list);
program.command("read").summary("a note").description("Prints a note.").argument("<path>", "the note, vault-relative").action(read);
program
  .command("grep")
  .summary("lines matching a pattern")
  .description("Prints every line matching <pattern> (a regular expression) as path:line:text.")
  .argument("<pattern>", "a regular expression; after --, one starting with - too")
  .action(grep);
program
  .command("write-curated")
  .summary("writes a curated note from stdin")
  .description("Writes a curated note, the body read from stdin.")
  .argument("<path>", "curated/…, vault-relative")
  .option("--author <name>", "who wrote it")
  .addHelpText("after", "\nExample:\n  cat note.md | mfw vault write-curated curated/standards/new-note.md --author luca")
  .action((path: string, opts: { author?: string }) => writeCurated(path, opts.author));
program
  .command("write-raw")
  .summary("writes raw material from stdin")
  .description("Writes raw material for the nightly review to triage, the body read from stdin. An entry over 64 KiB is refused: the review triages only smaller ones.")
  .argument("<path>", "raw/…, vault-relative")
  .action(writeRaw);
const reviews = program
  .command("review")
  .summary("what the nightly passes left for a person to decide")
  .description("Lists and decides the review entries the nightly review opens (review/…), on a locked note it would have changed.")
  .helpCommand(false);
reviews.command("list").summary("the open entries").description("Lists the open entries, one per line: id, kind, note, when it was opened.").action(reviewList);
reviews
  .command("show")
  .summary("an entry")
  .description("Prints an entry: its note, why it was opened, the turns behind it, the text proposed in the note's place.")
  .argument("<id>", "as mfw vault review list prints it")
  .action((id: string) => review("show", id));
reviews
  .command("accept")
  .summary("applies an entry")
  .description("Applies an entry and closes it: a curated or locked note gets the proposed text, a learned standard is deleted (corrections learn it again).")
  .argument("<id>", "as mfw vault review list prints it")
  .action((id: string) => review("accept", id));
reviews
  .command("reject")
  .summary("keeps the note as it is")
  .description("Closes an entry keeping the note as it is: marked validated, except a locked note's, whose entry just closes.")
  .argument("<id>", "as mfw vault review list prints it")
  .action((id: string) => review("reject", id));
program
  .command("lock")
  .summary("a curated doc only people change")
  .description("Locks a curated doc: the nightly review leaves it alone, only people change it.")
  .argument("<path>", "curated/…, vault-relative")
  .action((path: string) => setLocked("lock", path));
program
  .command("unlock")
  .summary("unlocks a curated doc")
  .description("Unlocks a curated doc locked with mfw vault lock.")
  .argument("<path>", "curated/…, vault-relative")
  .action((path: string) => setLocked("unlock", path));

await program.parseAsync(process.argv.slice(2), { from: "user" });
