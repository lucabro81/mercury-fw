import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applySuiteEnv, cleanEnv } from "./clean-env.ts";

describe("cleanEnv", () => {
  test("keeps what a process needs to run, drops everything else", () => {
    const env: Record<string, string | undefined> = {
      PATH: "/bin",
      HOME: "/Users/ada",
      TMPDIR: "/tmp",
      LANG: "en_US.UTF-8",
      LC_ALL: "C",
      TERM: "xterm",
      HTTPS_PROXY: "http://proxy",
      no_proxy: "localhost",
      SSL_CERT_FILE: "/certs.pem",
      BUN_INSTALL: "/bun",
      UV_CACHE_DIR: "/uv",
      XDG_CACHE_HOME: "/cache",
      XDG_DATA_HOME: "/data",
      XDG_CONFIG_HOME: "/Users/ada/.config",
      MFW_APP_DIR: "/apps/shop",
      JIRA_SITE_URL: "https://real.atlassian.net",
      ORDERS_API_KEY: "sk-real",
      OLLAMA_HOST: "http://host.docker.internal:11434",
      QDRANT_URL: "http://qdrant:6333",
      AWS_SECRET_ACCESS_KEY: "x",
      PATHS: "x",
    };
    cleanEnv(env);
    expect(Object.keys(env)).toEqual(["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TERM", "HTTPS_PROXY", "no_proxy", "SSL_CERT_FILE", "BUN_INSTALL", "UV_CACHE_DIR", "XDG_CACHE_HOME", "XDG_DATA_HOME", "MFW_APP_DIR"]);
  });
});

describe("applySuiteEnv", () => {
  test("sets the suite's values, and takes them away for the next suite", () => {
    const env: Record<string, string | undefined> = { PATH: "/bin", TZ: "UTC" };
    applySuiteEnv({ JIRA_SITE_URL: "https://example.atlassian.net", TZ: "Europe/Rome" }, env);
    expect(env).toEqual({ PATH: "/bin", JIRA_SITE_URL: "https://example.atlassian.net", TZ: "Europe/Rome" });
    applySuiteEnv({ ORDERS_URL: "http://orders" }, env);
    expect(env).toEqual({ PATH: "/bin", TZ: "UTC", ORDERS_URL: "http://orders" });
    applySuiteEnv(undefined, env);
    expect(env).toEqual({ PATH: "/bin", TZ: "UTC" });
  });
});

// The whole command, in an app: a suite's plugin must see the suite's values, never the app's or the shell's.
describe("the bench in an app", () => {
  test("a suite sees its own values and none of the variables it was run with", async () => {
    const app = mkdtempSync(join(tmpdir(), "model-bench-env-"));
    try {
      mkdirSync(join(app, "bench/probe"), { recursive: true });
      writeFileSync(
        join(app, "bench/models.ts"),
        `const server = { provider: "stand-in", name: "here", endpoint: "http://stand-in", capacity: 1, backgroundSlots: 1, languageModel: () => ({}), embeddingModel: () => ({}), describe: (h) => h.name, health: async () => ({ ok: true }) };
export default { m: { server, kind: "language", name: "m", settings: {}, capacity: 1 } };`,
      );
      writeFileSync(
        join(app, "bench/probe/index.ts"),
        `const atLoad = process.env.PROBE_KEY ?? "none";
export default {
  env: { PROBE_URL: "http://stand-in" },
  compose: () => { throw new Error(\`key at load: \${atLoad}, key: \${process.env.PROBE_KEY ?? "none"}, url: \${process.env.PROBE_URL}\`); },
  tasks: [{ id: "a", split: "test", taskType: "t", turns: ["x"], check: () => {} }],
};`,
      );
      const proc = Bun.spawn([process.execPath, join(import.meta.dir, "bin.ts"), "run", "probe", "--models", "m"], {
        cwd: app,
        env: { ...process.env, MFW_APP_DIR: app, PROBE_KEY: "sk-real", PROBE_URL: "https://real" },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
      expect(err).toContain("key at load: none, key: none, url: http://stand-in");
      expect(code).toBe(1);
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  });
});
