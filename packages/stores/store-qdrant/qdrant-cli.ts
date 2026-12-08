#!/usr/bin/env bun
/**
 * Read-only CLI for Qdrant's collections (the memory's, the archive's, any
 * other) — runs INSIDE the Mercury container (where `QDRANT_URL` reaches
 * Qdrant): `mfw qdrant`, which this package declares (`mercury.commands` in
 * its package.json), runs it in a one-off container, and on the host for its
 * help (commander parses and checks the command line before Qdrant is asked
 * anything).
 * `list` shows the collections and their sizes, `read` a collection's points:
 * newest first where the collection has a `timestamp` payload index (episodic
 * memory, the verbatim archive), in Qdrant's own order otherwise, and it says
 * which. Nothing here writes.
 */
import { Command, CommanderError, InvalidArgumentError } from "commander";
import { QdrantClient } from "@qdrant/js-client-rest";
import { scrollCollection } from "./qdrant-scroll.ts";

type ScrollOffset = string | number | Record<string, unknown> | null;

/** The slice of the Qdrant client this CLI uses. */
export type QdrantCliClient = {
  getCollections(): Promise<{ collections: Array<{ name: string }> }>;
  count(collection: string, params: { exact: boolean }): Promise<{ count: number }>;
  scroll(
    collection: string,
    params: {
      limit: number;
      offset?: ScrollOffset;
      with_payload: boolean;
      order_by?: { key: string; direction: "asc" | "desc" };
    },
  ): Promise<{
    points: Array<{ id: string | number; payload?: Record<string, unknown> | null }>;
    next_page_offset?: ScrollOffset;
  }>;
};

type Io = { client: QdrantCliClient; out: (line: string) => void; err: (line: string) => void };

/** The help's closing paragraph: mfw runs `qdrant` from inside an app. */
const INSIDE_AN_APP = "\nRun it from the app's folder or any folder under it (the one holding mercury.config.ts).";

/** `--limit`'s value: a positive whole number. */
function positiveInt(value: string): number {
  if (!/^\d+$/.test(value) || Number(value) < 1) {
    throw new InvalidArgumentError(`--limit takes a positive whole number (got "${value}").`);
  }
  return Number(value);
}

/** A point as the lines `read` prints: its id, then one indented line per payload field. */
function pointLines(point: { id: string | number; payload?: Record<string, unknown> | null }): string[] {
  const fields = Object.entries(point.payload ?? {}).map(
    ([key, value]) => `  ${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
  );
  return [String(point.id), ...fields, ""];
}

/** Whether `err` is Qdrant refusing to order by a field it has no index on
 * (HTTP 400, "No range index for `order_by` key"). */
function isMissingOrderIndex(err: unknown): boolean {
  const e = err as { status?: number; message?: string; data?: unknown };
  const text = `${e?.message ?? ""} ${JSON.stringify(e?.data ?? "")}`;
  return (e?.status === 400 || /\b400\b/.test(text)) && /index/i.test(text);
}

/** The collections and how many points each holds. */
async function list({ client, out, err }: Io): Promise<number> {
  let names: string[];
  try {
    names = (await client.getCollections()).collections.map((c) => c.name).sort();
  } catch (e) {
    err(`Can't reach Qdrant: ${String(e)}`);
    return 1;
  }
  try {
    if (names.length === 0) {
      out("No collections yet.");
      return 0;
    }
    for (const name of names) {
      out(`${name}  ${(await client.count(name, { exact: true })).count} points`);
    }
    return 0;
  } catch (e) {
    err(`Qdrant error: ${String(e)}`);
    return 1;
  }
}

/** `limit` of `collection`'s points: newest first where it has a timestamp index, in Qdrant's own order otherwise. */
async function read(collection: string, limit: number, { client, out, err }: Io): Promise<number> {
  let names: string[];
  try {
    names = (await client.getCollections()).collections.map((c) => c.name).sort();
  } catch (e) {
    err(`Can't reach Qdrant: ${String(e)}`);
    return 1;
  }
  try {
    if (!names.includes(collection)) {
      err(`No collection "${collection}". There are: ${names.join(", ") || "none"}.`);
      return 1;
    }
    let points: Array<{ id: string | number; payload?: Record<string, unknown> | null }>;
    try {
      // Qdrant orders by a payload field only when it has an index on it.
      ({ points } = await client.scroll(collection, {
        limit,
        with_payload: true,
        order_by: { key: "timestamp", direction: "desc" },
      }));
    } catch (e) {
      if (!isMissingOrderIndex(e)) throw e;
      err(`${collection} has no timestamp index: points in Qdrant's own order.`);
      ({ points } = await scrollCollection(client, collection, { limit }));
    }
    points.flatMap(pointLines).forEach((line) => out(line));
    return 0;
  } catch (e) {
    err(`Qdrant error: ${String(e)}`);
    return 1;
  }
}

/** Runs the CLI on `argv` against `io.client`; returns the exit code. The
 * command line is checked (and the help printed) before Qdrant is asked
 * anything. */
export async function runQdrantCli(argv: string[], io: Io): Promise<number> {
  const lines = (write: (line: string) => void) => (text: string) => text.replace(/\n$/, "").split("\n").forEach(write);
  const result = { code: 0 };
  const program = new Command("mfw qdrant")
    .description("Reads Qdrant's collections (the memory's, the conversation archive's, any other), in a one-off container. Read-only.")
    .helpCommand(false)
    .addHelpText("after", INSIDE_AN_APP);
  program
    .command("list")
    .summary("the collections and their points")
    .description("Lists the collections and how many points each holds.")
    .action(async () => {
      result.code = await list(io);
    });
  program
    .command("read")
    .summary("a collection's points")
    .description(
      "Prints a collection's points, each as its id and one line per payload field: newest first where the collection has a timestamp index, in Qdrant's own order otherwise.",
    )
    .argument("<collection>", "as mfw qdrant list prints it")
    .option("--limit <n>", "how many points (default: 20)", positiveInt)
    .action(async (collection: string, opts: { limit?: number }) => {
      result.code = await read(collection, opts.limit ?? 20, io);
    });
  const configure = (cmd: Command): void => {
    cmd.exitOverride().configureOutput({ writeOut: lines(io.out), writeErr: lines(io.err) });
    cmd.commands.forEach(configure);
  };
  configure(program);
  try {
    await program.parseAsync(argv, { from: "user" });
    return result.code;
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode;
    throw e;
  }
}

if (import.meta.main) {
  const client = new QdrantClient({ url: process.env.QDRANT_URL || "http://qdrant:6333" });
  process.exit(
    await runQdrantCli(process.argv.slice(2), {
      client,
      out: (line) => console.log(line),
      err: (line) => console.error(line),
    }),
  );
}
