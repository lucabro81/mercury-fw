/**
 * What `mfw create` reads of each package it can write into an app: its
 * version and what its package.json declares (`mercury.env`, the
 * capabilities, a CLI login), from the registry or from a packed tarball.
 */
import { describe, expect, test } from "bun:test";
import { availableManifests, packageManifests, readManifest } from "./manifests.ts";
import { cliVersion } from "./versions.ts";

/** A fake registry answering `/<name>/<tag>` from `packages` (tag `latest` or a version), recording what was asked. */
function fakeRegistry(packages: Record<string, Record<string, Record<string, unknown>>>) {
  const asked: string[] = [];
  const fetchFn = async (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    asked.push(url);
    const m = /^https:\/\/registry\.test\/(.+)\/([^/]+)$/.exec(url);
    const body = m ? packages[decodeURIComponent(m[1]!)]?.[m[2]!] : undefined;
    return body === undefined ? new Response("not found", { status: 404 }) : Response.json(body);
  };
  return { asked, fetchFn: fetchFn as typeof fetch };
}

const JIRA = {
  name: "@mercury-fw/plugin-jira",
  version: "0.9.1",
  mercury: {
    env: [{ name: "JIRA_SITE_URL", description: "the Jira site", required: true }],
    cliCredentials: { folder: "jira-cli", setup: ["jira", "init"] },
  },
};
const STORE = {
  name: "@mercury-fw/store-qdrant",
  version: cliVersion(),
  mercury: {
    env: [{ name: "QDRANT_URL", description: "Qdrant's address", example: "http://qdrant:6333" }],
    provides: ["vectorIndex", "conversationStore"],
  },
};

describe("readManifest", () => {
  test("the version, the variables, the capabilities and whether it keeps a CLI login", () => {
    expect(readManifest(JIRA)).toEqual({
      name: "@mercury-fw/plugin-jira",
      version: "0.9.1",
      env: [{ name: "JIRA_SITE_URL", description: "the Jira site", required: true }],
      capabilities: { needs: [], uses: [], provides: [] },
      cliCredentials: true,
    });
    expect(readManifest(STORE)).toMatchObject({ capabilities: { needs: [], uses: [], provides: ["vectorIndex", "conversationStore"] }, cliCredentials: false });
  });

  test("a package declaring nothing reads as nothing declared", () => {
    expect(readManifest({ name: "@mercury-fw/profile", version: "1.0.0" })).toEqual({
      name: "@mercury-fw/profile",
      version: "1.0.0",
      env: [],
      capabilities: { needs: [], uses: [], provides: [] },
      cliCredentials: false,
    });
  });

  test("a manifest without a name or a version, or with a malformed declaration, is refused", () => {
    expect(() => readManifest({ version: "1.0.0" })).toThrow("a package.json without a name");
    expect(() => readManifest({ name: "@mercury-fw/x" })).toThrow("@mercury-fw/x: a package.json without a version");
    expect(() => readManifest({ name: "@mercury-fw/x", version: "1.0.0", mercury: { needs: "auth" } })).toThrow(
      "@mercury-fw/x: invalid mercury.needs",
    );
  });
});

describe("packageManifests", () => {
  test("a framework package is read at the CLI's version, any other at the registry's latest", async () => {
    const { asked, fetchFn } = fakeRegistry({
      "@mercury-fw/plugin-jira": { latest: JIRA },
      "@mercury-fw/store-qdrant": { [cliVersion()]: STORE },
    });
    const manifests = await packageManifests(["@mercury-fw/plugin-jira", "@mercury-fw/store-qdrant"], { registry: "https://registry.test/", fetchFn });
    expect([...manifests.keys()]).toEqual(["@mercury-fw/plugin-jira", "@mercury-fw/store-qdrant"]);
    expect(manifests.get("@mercury-fw/plugin-jira")?.version).toBe("0.9.1");
    expect(manifests.get("@mercury-fw/store-qdrant")?.capabilities.provides).toEqual(["vectorIndex", "conversationStore"]);
    expect(asked.sort()).toEqual([
      `https://registry.test/@mercury-fw%2Fplugin-jira/latest`,
      `https://registry.test/@mercury-fw%2Fstore-qdrant/${cliVersion()}`,
    ]);
  });

  test("a packed package is read from its tarball's manifest, and the registry isn't asked for it", async () => {
    const { asked, fetchFn } = fakeRegistry({});
    const local = new Map<string, unknown>([["@mercury-fw/plugin-jira", { ...JIRA, version: "0.9.2" }]]);
    const manifests = await packageManifests(["@mercury-fw/plugin-jira"], { registry: "https://registry.test", fetchFn, local });
    expect(manifests.get("@mercury-fw/plugin-jira")?.version).toBe("0.9.2");
    expect(asked).toEqual([]);
  });

  test("a package the registry doesn't have, or a registry that can't be reached, is refused naming the package", async () => {
    const { fetchFn } = fakeRegistry({});
    await expect(packageManifests(["@mercury-fw/plugin-x"], { registry: "https://registry.test", fetchFn })).rejects.toThrow(
      "@mercury-fw/plugin-x is not on https://registry.test",
    );
    const down = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    await expect(packageManifests(["@mercury-fw/plugin-x"], { registry: "https://registry.test", fetchFn: down })).rejects.toThrow(
      "Can't reach https://registry.test to look up @mercury-fw/plugin-x",
    );
  });

  test("a malformed declaration on the registry is refused, naming the package", async () => {
    const { fetchFn } = fakeRegistry({ "@mercury-fw/plugin-x": { latest: { name: "@mercury-fw/plugin-x", version: "1.0.0", mercury: { env: {} } } } });
    await expect(packageManifests(["@mercury-fw/plugin-x"], { registry: "https://registry.test", fetchFn })).rejects.toThrow(
      "@mercury-fw/plugin-x: invalid mercury.env",
    );
  });
});

describe("availableManifests", () => {
  // A catalog package is published by hand the first time, maybe after a CLI that offers it.
  test("a package the registry doesn't have yet is left out, named, and the rest are read", async () => {
    const { fetchFn } = fakeRegistry({ "@mercury-fw/plugin-jira": { latest: JIRA } });
    const { manifests, missing } = await availableManifests(["@mercury-fw/plugin-jira", "@mercury-fw/plugin-new"], { registry: "https://registry.test", fetchFn });
    expect([...manifests.keys()]).toEqual(["@mercury-fw/plugin-jira"]);
    expect(missing).toEqual(["@mercury-fw/plugin-new"]);
  });

  test("a registry that can't be reached is still refused", async () => {
    const down = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    await expect(availableManifests(["@mercury-fw/plugin-jira"], { registry: "https://registry.test", fetchFn: down })).rejects.toThrow(
      "Can't reach https://registry.test to look up @mercury-fw/plugin-jira",
    );
  });
});
