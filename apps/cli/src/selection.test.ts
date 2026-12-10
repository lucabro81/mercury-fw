/**
 * The packages an app is made of, as `mfw create` lets a person pick them:
 * what a package needs comes along, a capability one package already holds
 * keeps the others out (except auth), and nothing needed can go.
 */
import { describe, expect, test } from "bun:test";
import { createSelection, type SelectionEntry } from "./selection.ts";

/** An entry with the capabilities it declares. */
const entry = (id: string, caps: { needs?: string[]; uses?: string[]; provides?: string[] } = {}): SelectionEntry => ({
  id,
  capabilities: { needs: caps.needs ?? [], uses: caps.uses ?? [], provides: caps.provides ?? [] },
});

/** A catalog shaped like the real one. */
const CATALOG: SelectionEntry[] = [
  entry("channel-http", { needs: ["auth"], uses: ["conversationStore", "vectorIndex"] }),
  entry("auth-oidc", { provides: ["auth"] }),
  entry("auth-static", { provides: ["auth"] }),
  entry("directory-static", { provides: ["directory"] }),
  entry("zitadel-directory", { provides: ["directory"] }),
  entry("plugin-jira"),
  entry("plugin-web-search", { needs: ["webSearchBackend"] }),
  entry("web-search-searxng", { provides: ["webSearchBackend"] }),
  entry("conversation-window", { uses: ["conversationStore"], provides: ["conversation"] }),
  entry("context-files", { uses: ["conversationStore"], provides: ["conversation"] }),
  entry("wiki", { uses: ["conversationStore"], provides: ["wikiNotes"] }),
  entry("memory", { needs: ["vectorIndex", "embedding"], uses: ["wikiNotes"] }),
  entry("corrections", { needs: ["vectorIndex", "embedding", "wikiNotes"] }),
  entry("archive", { needs: ["conversationStore"] }),
  entry("store-qdrant", { provides: ["vectorIndex", "conversationStore"] }),
  entry("trace-jsonl", { provides: ["traceSink"] }),
];

/** The ticked rows as `id:who`. */
const ticked = (s: ReturnType<typeof createSelection>) =>
  s
    .view()
    .rows.filter((r) => r.ticked)
    .map((r) => `${r.id}:${r.by}`);

const row = (s: ReturnType<typeof createSelection>, id: string) => s.view().rows.find((r) => r.id === id)!;

describe("ticking", () => {
  test("a package needing nothing is ticked alone, by the person", () => {
    const s = createSelection(CATALOG);
    expect(s.toggle("plugin-jira")).toEqual({ ok: true });
    expect(ticked(s)).toEqual(["plugin-jira:person"]);
    expect(s.chosen()).toEqual(["plugin-jira"]);
  });

  test("what a package needs with a single provider comes along, ticked by the selection, saying for whom", () => {
    const s = createSelection(CATALOG);
    s.toggle("memory");
    expect(ticked(s)).toEqual(["memory:person", "store-qdrant:selection"]);
    expect(row(s, "store-qdrant").addedFor).toEqual(["memory"]);
  });

  test("needs come along recursively, each once", () => {
    const s = createSelection(CATALOG);
    s.toggle("corrections");
    expect(ticked(s)).toEqual(["wiki:selection", "corrections:person", "store-qdrant:selection"]);
    expect(row(s, "store-qdrant").addedFor).toEqual(["corrections"]);
  });

  test("what a package only uses doesn't come along, nor does what the app's config meets (embedding)", () => {
    const s = createSelection(CATALOG);
    s.toggle("conversation-window");
    expect(ticked(s)).toEqual(["conversation-window:person"]);
    expect(s.view().unmet).toEqual([]);
  });

  test("a need with several providers ticks none of them and is unmet until one is picked", () => {
    const s = createSelection(CATALOG);
    s.toggle("channel-http");
    expect(ticked(s)).toEqual(["channel-http:person"]);
    expect(s.view().unmet).toEqual([{ capability: "auth", neededBy: ["channel-http"], providers: ["auth-oidc", "auth-static"] }]);
    s.toggle("auth-static");
    expect(s.view().unmet).toEqual([]);
  });

  test("several providers of auth are fine", () => {
    const s = createSelection(CATALOG);
    s.toggle("auth-oidc");
    expect(s.toggle("auth-static")).toEqual({ ok: true });
    expect(ticked(s)).toEqual(["auth-oidc:person", "auth-static:person"]);
    expect(row(s, "auth-static").disabledBy).toBeUndefined();
  });

  test("a capability one package holds keeps the others out, saying who holds it", () => {
    const s = createSelection(CATALOG);
    s.toggle("directory-static");
    expect(row(s, "zitadel-directory").disabledBy).toEqual({ capability: "directory", by: "directory-static" });
    expect(s.toggle("zitadel-directory")).toEqual({ ok: false, reason: "directory-static already provides directory" });
    expect(ticked(s)).toEqual(["directory-static:person"]);
  });
});

describe("unticking", () => {
  test("a package another one needs can't go, saying which ones", () => {
    const s = createSelection(CATALOG);
    s.toggle("memory");
    s.toggle("archive");
    expect(row(s, "store-qdrant").lockedBy).toEqual(["memory", "archive"]);
    expect(s.toggle("store-qdrant")).toEqual({ ok: false, reason: "needed by memory, archive" });
    expect(ticked(s)).toEqual(["memory:person", "archive:person", "store-qdrant:selection"]);
  });

  test("one of two providers can go; the last one can't while something needs it", () => {
    const s = createSelection(CATALOG);
    s.toggle("channel-http");
    s.toggle("auth-oidc");
    s.toggle("auth-static");
    expect(s.toggle("auth-oidc")).toEqual({ ok: true });
    expect(s.toggle("auth-static")).toEqual({ ok: false, reason: "needed by channel-http" });
  });

  test("what the selection ticked goes once nothing needs it any more", () => {
    const s = createSelection(CATALOG);
    s.toggle("corrections");
    expect(s.toggle("corrections")).toEqual({ ok: true });
    expect(ticked(s)).toEqual([]);
  });

  test("what the selection ticked stays while something else still needs it", () => {
    const s = createSelection(CATALOG);
    s.toggle("memory");
    s.toggle("archive");
    s.toggle("memory");
    expect(ticked(s)).toEqual(["archive:person", "store-qdrant:selection"]);
    expect(row(s, "store-qdrant").addedFor).toEqual(["archive"]);
  });

  test("what the person ticked stays when what needed it goes", () => {
    const s = createSelection(CATALOG);
    s.toggle("store-qdrant");
    s.toggle("memory");
    s.toggle("memory");
    expect(ticked(s)).toEqual(["store-qdrant:person"]);
  });

  test("a package the selection ticked, picked by the person later, is theirs", () => {
    const s = createSelection(CATALOG);
    s.toggle("plugin-web-search");
    expect(ticked(s)).toEqual(["plugin-web-search:person", "web-search-searxng:selection"]);
    s.claim("web-search-searxng");
    s.toggle("plugin-web-search");
    expect(ticked(s)).toEqual(["web-search-searxng:person"]);
  });
});

describe("a template's packages", () => {
  test("aren't rows, can't be toggled, and provide what they provide", () => {
    const s = createSelection(CATALOG, { fixed: ["channel-http", "auth-static", "store-qdrant"] });
    expect(s.view().rows.map((r) => r.id)).not.toContain("store-qdrant");
    expect(s.toggle("store-qdrant")).toEqual({ ok: false, reason: "store-qdrant is part of the template" });
    s.toggle("memory");
    expect(ticked(s)).toEqual(["memory:person"]);
    expect(s.view().unmet).toEqual([]);
    expect(s.chosen()).toEqual(["memory"]);
  });

  test("hold their capabilities: another provider of one stays out", () => {
    const s = createSelection(CATALOG, { fixed: ["directory-static"] });
    expect(row(s, "zitadel-directory").disabledBy).toEqual({ capability: "directory", by: "directory-static" });
  });

  test("hold the conversation: the other context strategy stays out", () => {
    const s = createSelection(CATALOG, { fixed: ["channel-http", "auth-oidc", "conversation-window"] });
    expect(row(s, "context-files").disabledBy).toEqual({ capability: "conversation", by: "conversation-window" });
  });

  test("their own needs count: a template that leaves one unmet says so", () => {
    expect(createSelection(CATALOG, { fixed: ["channel-http"] }).view().unmet).toEqual([
      { capability: "auth", neededBy: ["channel-http"], providers: ["auth-oidc", "auth-static"] },
    ]);
  });
});

describe("a need no package left can meet", () => {
  // Its only provider also provides a capability another package already holds, so it can't come.
  const entries = [entry("dir-a", { provides: ["directory"] }), entry("dir-and-foo", { provides: ["directory", "foo"] }), entry("needs-foo", { needs: ["foo"] })];

  test("is unmet with no provider to pick, and says so", () => {
    const s = createSelection(entries);
    s.toggle("dir-a");
    s.toggle("needs-foo");
    expect(s.view().unmet).toEqual([{ capability: "foo", neededBy: ["needs-foo"], providers: [] }]);
    const t = createSelection(entries);
    expect(t.pick(["dir-a", "needs-foo"])).toEqual(["needs-foo needs foo, which no package that can still be added provides"]);
  });
});

describe("pick", () => {
  test("ticks each id in order, as the person, with what each needs", () => {
    const s = createSelection(CATALOG, { fixed: ["channel-http", "auth-static"] });
    expect(s.pick(["corrections", "plugin-jira"])).toEqual([]);
    expect(s.chosen()).toEqual(["plugin-jira", "wiki", "corrections", "store-qdrant"]);
  });

  test("an unknown id, a clash, an id already in the template and an unmet need are problems, each named", () => {
    const t = createSelection(CATALOG, { fixed: ["auth-static"] });
    expect(t.pick(["nope", "directory-static", "zitadel-directory", "auth-static"])).toEqual([
      "nope isn't a package mfw create knows",
      "zitadel-directory: directory-static already provides directory",
      "auth-static: auth-static is part of the template",
    ]);
    const u = createSelection(CATALOG);
    expect(u.pick(["channel-http"])).toEqual(["channel-http needs auth: add one of auth-oidc, auth-static"]);
  });
});
