/**
 * The capabilities a package declares in its package.json (`mercury.needs`,
 * `mercury.uses`, `mercury.provides`): read as data, checked, and refused with
 * the package's name and the field when malformed.
 */
import { describe, expect, test } from "bun:test";
import { readPackageCapabilities } from "./package-capabilities.ts";

/** A package.json-shaped object declaring `mercury`. */
const pkg = (mercury: Record<string, unknown>) => ({ name: "@mercury-fw/plugin-x", mercury });

describe("readPackageCapabilities", () => {
  test("reads the three lists as declared, in their order", () => {
    expect(
      readPackageCapabilities(pkg({ needs: ["vectorIndex", "embedding"], uses: ["wikiNotes"], provides: ["conversationStore", "auth"] })),
    ).toEqual({ needs: ["vectorIndex", "embedding"], uses: ["wikiNotes"], provides: ["conversationStore", "auth"] });
  });

  test("a list not declared reads as empty", () => {
    const none = { needs: [], uses: [], provides: [] };
    expect(readPackageCapabilities({ name: "@mercury-fw/plugin-x" })).toEqual(none);
    expect(readPackageCapabilities(pkg({ env: [] }))).toEqual(none);
    expect(readPackageCapabilities(pkg({ provides: ["auth"] }))).toEqual({ needs: [], uses: [], provides: ["auth"] });
  });

  test("a list that isn't an array is refused, naming the package and the field", () => {
    expect(() => readPackageCapabilities(pkg({ needs: "vectorIndex" }))).toThrow(
      "@mercury-fw/plugin-x: invalid mercury.needs: expected an array of capability names",
    );
    expect(() => readPackageCapabilities(pkg({ provides: { auth: true } }))).toThrow(
      "@mercury-fw/plugin-x: invalid mercury.provides: expected an array of capability names",
    );
  });

  test("a name that isn't camelCase is refused, with every bad one listed", () => {
    expect(() => readPackageCapabilities(pkg({ uses: ["wikiNotes", "Vector-Index", 3, ""] }))).toThrow(
      '@mercury-fw/plugin-x: invalid mercury.uses: "Vector-Index" isn\'t a capability name (camelCase, e.g. vectorIndex); "3" isn\'t a capability name (camelCase, e.g. vectorIndex); "" isn\'t a capability name (camelCase, e.g. vectorIndex)',
    );
    for (const name of ["VectorIndex", "vector_index", "vector index", "1store"]) {
      expect(() => readPackageCapabilities(pkg({ needs: [name] }))).toThrow(`"${name}" isn't a capability name`);
    }
  });

  test("a name listed twice in one list is refused", () => {
    expect(() => readPackageCapabilities(pkg({ provides: ["auth", "auth"] }))).toThrow(
      "@mercury-fw/plugin-x: invalid mercury.provides: auth is listed twice",
    );
  });

  test("a capability both needed and used is refused: needed already covers it", () => {
    expect(() => readPackageCapabilities(pkg({ needs: ["vectorIndex"], uses: ["vectorIndex", "wikiNotes"] }))).toThrow(
      "@mercury-fw/plugin-x: invalid mercury.uses: vectorIndex is also in mercury.needs",
    );
  });
});
