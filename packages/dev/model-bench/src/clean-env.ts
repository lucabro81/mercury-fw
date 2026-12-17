/**
 * What of the environment reaches a run. Started from an app's folder, the
 * bench gets the app's real variables (Bun loads the app's environment file,
 * for `mfw` too): with them, a suite that forgets to fake something could
 * reach the real service, its key at hand. So only what a process needs to
 * run is kept, by a list of what stays: a variable nobody thought of is left
 * out. The values the suite's plugins read come from the suite (`Suite.env`),
 * the models from `bench/models.ts`, which writes its servers' addresses
 * itself: the app's `OLLAMA_HOST` doesn't reach it either.
 */

type Env = Record<string, string | undefined>;

/** The variables that stay: the shell's, the locale's, the terminal's, the network's (proxies, certificates) and the app's folder. */
const KEPT = new Set([
  ...["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TMP", "TEMP"],
  ...["LANG", "LANGUAGE", "TZ"],
  ...["TERM", "COLORTERM", "NO_COLOR", "FORCE_COLOR", "CI"],
  ...["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"],
  ...["SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS"],
  // uv's cache and Pythons on a Linux that moves them. Not XDG_CONFIG_HOME: the CLIs keep their logins there.
  ...["XDG_CACHE_HOME", "XDG_DATA_HOME"],
  "MFW_APP_DIR",
]);

/** The families that stay whole: the locale's, Bun's, and uv's, which runs SkillOpt. */
const KEPT_PREFIXES = ["LC_", "BUN_", "UV_"];

/** Drops from `env` every variable a run has no business with. */
export function cleanEnv(env: Env = process.env): void {
  for (const name of Object.keys(env)) {
    if (!KEPT.has(name) && !KEPT_PREFIXES.some((prefix) => name.startsWith(prefix))) delete env[name];
  }
}

/** What the suite before changed, by variable: the value to put back. */
let replaced = new Map<string, string | undefined>();

/** Gives `env` the values a suite declares, after taking away the ones of the suite before. */
export function applySuiteEnv(values: Record<string, string> | undefined, env: Env = process.env): void {
  for (const [name, value] of replaced) {
    if (value === undefined) delete env[name];
    else env[name] = value;
  }
  replaced = new Map(Object.keys(values ?? {}).map((name) => [name, env[name]]));
  for (const [name, value] of Object.entries(values ?? {})) env[name] = value;
}
