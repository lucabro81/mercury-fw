/**
 * The `mfw` command line (commander): what each command line reaches, with
 * which arguments, and what's refused before anything runs. `create` and the
 * app commands are fakes here; their behaviour has its own tests.
 */
import { describe, expect, test } from "bun:test";
import type { CreateArgs } from "./args.ts";
import type { AppPackageCommands, PackageCommand } from "./app/package-commands.ts";
import { runProgram, type AppCommands } from "./program.ts";

/** Handlers that record what they receive, and captured output. */
function harness({ code = 0, appError, packages }: { code?: number; appError?: string; packages?: AppPackageCommands } = {}) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      return code;
    };
  const app: AppCommands = {
    start: record("start"),
    restart: record("restart"),
    stop: record("stop"),
    logs: record("logs"),
    repl: record("repl"),
    shell: record("shell"),
    identity: record("identity"),
    reset: record("reset"),
    credentialsSetup: record("credentialsSetup"),
    credentialsCheck: record("credentialsCheck"),
    credentialsReset: record("credentialsReset"),
    localPackages: record("localPackages"),
    localPackagesOff: record("localPackagesOff"),
    e2e: record("e2e"),
    pluginCreate: record("pluginCreate"),
    agentFiles: record("agentFiles"),
    packageCommand: record("packageCommand"),
  };
  const builtIns: string[][] = [];
  const out: string[] = [];
  const err: string[] = [];
  const run = (...argv: string[]) =>
    runProgram(
      argv,
      {
        create: async (args: CreateArgs) => {
          calls.push(["create", args]);
          return code;
        },
        upgrade: async () => {
          calls.push(["upgrade"]);
          return code;
        },
        app: () => {
          if (appError !== undefined) throw new Error(appError);
          return app;
        },
        packageCommands: (names: string[]) => {
          builtIns.push(names);
          return packages;
        },
      },
      { writeOut: (s) => void out.push(s), writeErr: (s) => void err.push(s) },
    );
  return { run, calls, builtIns, out: () => out.join(""), err: () => err.join("") };
}

describe("create", () => {
  test("the folder alone: nothing answered, wizard not skipped", async () => {
    const h = harness();
    expect(await h.run("create", "my-app")).toBe(0);
    expect(h.calls).toEqual([["create", { dir: "my-app", yes: false, install: true, git: true }]]);
  });

  test("every flag", async () => {
    const h = harness();
    await h.run(
      "create",
      "apps/demo",
      "--name",
      "demo",
      "--assistant-name",
      "Hermes",
      "--role",
      "the release assistant",
      "--channels",
      "http,google-chat",
      "--plugins",
      "jira",
      "--auth",
      "static",
      "--directory",
      "zitadel",
      "--git-remote",
      "git@example.com:acme/demo.git",
      "--yes",
    );
    expect(h.calls).toEqual([
      [
        "create",
        {
          dir: "apps/demo",
          name: "demo",
          assistantName: "Hermes",
          role: "the release assistant",
          channels: ["http", "google-chat"],
          plugins: ["jira"],
          auth: "static",
          directory: "zitadel",
          gitRemote: "git@example.com:acme/demo.git",
          yes: true,
          install: true,
          git: true,
        },
      ],
    ]);
  });

  test("lists tolerate spaces and empty items; an empty list means none", async () => {
    const h = harness();
    await h.run("create", "d", "--channels", " http , ", "--plugins", "");
    expect(h.calls[0]?.[1]).toMatchObject({ channels: ["http"], plugins: [] });
  });

  test("--local-packages: the folder of tarballs, as typed", async () => {
    const h = harness();
    await h.run("create", "d", "--local-packages", "../.packs");
    expect(h.calls[0]?.[1]).toMatchObject({ localPackages: "../.packs" });
  });

  test("--no-install and --no-git turn the steps after writing off", async () => {
    const h = harness();
    await h.run("create", "d", "--no-install", "--no-git");
    expect(h.calls[0]?.[1]).toMatchObject({ install: false, git: false });
  });

  test("a blank --git-remote is no remote", async () => {
    const h = harness();
    await h.run("create", "d", "--git-remote", "  ");
    expect(h.calls[0]?.[1]).not.toHaveProperty("gitRemote");
  });

  test("--starter: the starter's id, as typed", async () => {
    const h = harness();
    await h.run("create", "my-app", "--starter", "jira-assistant");
    expect(h.calls).toEqual([["create", { dir: "my-app", starter: "jira-assistant", yes: false, install: true, git: true }]]);
  });

  test("--help lists the starters", async () => {
    const h = harness();
    await h.run("create", "--help");
    expect(h.out()).toContain("  jira-assistant  finds, reads and updates the team's Jira issues");
  });

  test("-y is --yes", async () => {
    const h = harness();
    await h.run("create", "d", "-y");
    expect((h.calls[0]?.[1] as CreateArgs).yes).toBe(true);
  });

  test.each([
    [[], "missing required argument 'folder'"],
    [["a", "b"], "too many arguments"],
    [["d", "--frobnicate"], "unknown option '--frobnicate'"],
  ])("create %p is refused: %s", async (args, message) => {
    const h = harness();
    expect(await h.run("create", ...args)).toBe(1);
    expect(h.err()).toContain(message);
    expect(h.calls).toEqual([]);
  });

  test("create's exit code comes back", async () => {
    expect(await harness({ code: 3 }).run("create", "d")).toBe(3);
  });
});

describe("app commands reach the app with their arguments", () => {
  test.each([
    [["start"], ["start", { noCache: false }]],
    [["start", "--no-cache"], ["start", { noCache: true }]],
    [["restart"], ["restart", { noCache: false }]],
    [["restart", "--no-cache"], ["restart", { noCache: true }]],
    [["stop"], ["stop"]],
    [["logs"], ["logs", undefined]],
    [["logs", "qdrant"], ["logs", "qdrant"]],
    [["repl"], ["repl"]],
    [["shell"], ["shell"]],
    [["reset", "memory"], ["reset", "memory"]],
    [["reset", "wiki"], ["reset", "wiki"]],
    [["reset", "data"], ["reset", "data"]],
    [["identity", "links"], ["identity", ["links"]]],
    [["identity", "link", "google-chat:users/1", "oidc:3123"], ["identity", ["link", "google-chat:users/1", "oidc:3123"]]],
    [["identity", "unlink", "google-chat:users/1"], ["identity", ["unlink", "google-chat:users/1"]]],
    [["credentials", "setup", "jira-cli"], ["credentialsSetup", "jira-cli", {}]],
    [["credentials", "setup", "jira-cli", "--user-app"], ["credentialsSetup", "jira-cli", { userApp: true }]],
    [["credentials", "check", "@mercury-fw/plugin-jira"], ["credentialsCheck", "@mercury-fw/plugin-jira"]],
    [["credentials", "reset", "jira-cli"], ["credentialsReset", "jira-cli", {}]],
    [["credentials", "reset", "jira-cli", "--user", "oidc:123"], ["credentialsReset", "jira-cli", { user: "oidc:123" }]],
    [["local-packages", "../../.packs"], ["localPackages", "../../.packs"]],
    [["local-packages", "--off"], ["localPackagesOff"]],
    [["e2e"], ["e2e", [], {}]],
    [["e2e", "a.e2e.ts", "b.e2e.ts", "--repeat", "3"], ["e2e", ["a.e2e.ts", "b.e2e.ts"], { repeat: 3 }]],
    [["plugin", "create", "tool", "guest-wifi"], ["pluginCreate", { kind: "tool", name: "guest-wifi" }]],
    [["agent-files"], ["agentFiles"]],
    [["plugin", "create", "context-strategy", "short-window"], ["pluginCreate", { kind: "context-strategy", name: "short-window" }]],
    [
      ["plugin", "create", "cli", "acme", "--cli-binary", "acme", "--cli-repo", "acme/acme-cli", "--cli-version", "1.2.3"],
      ["pluginCreate", { kind: "cli", name: "acme", cli: { binary: "acme", repo: "acme/acme-cli", version: "1.2.3" } }],
    ],
  ])("mfw %p", async (argv, call) => {
    const h = harness();
    expect(await h.run(...argv)).toBe(0);
    expect(h.calls).toEqual([call]);
  });

  test("the app command's exit code comes back", async () => {
    expect(await harness({ code: 2 }).run("identity", "links")).toBe(2);
  });

  test("outside an app: the error, exit 1", async () => {
    const h = harness({ appError: "Not inside a Mercury app: no mercury.config.ts in /tmp" });
    expect(await h.run("start")).toBe(1);
    expect(h.err()).toContain("Not inside a Mercury app");
  });
});

describe("refused before anything runs", () => {
  test.each([
    [["start", "--nocache"], "unknown option '--nocache'"],
    [["logs", "mercury", "qdrant"], "too many arguments"],
    [["logs", "--tail", "10"], "unknown option '--tail'"],
    [["reset"], "missing required argument 'target'"],
    [["reset", "everything"], "Allowed choices are memory, wiki, data"],
    [["reset", "wiki", "memory"], "too many arguments"],
    [["deploy"], "unknown command 'deploy'"],
    [["vault", "list"], "unknown command 'vault'"],
    [["memory", "list"], "unknown command 'memory'"],
    [["credentials", "setup"], "missing required argument 'plugin'"],
    [["credentials", "setup", "jira", "--from", "/x"], "unknown option '--from'"],
    [["credentials", "set", "jira"], "unknown command 'set'"],
    [["credentials", "reset", "jira", "bitbucket"], "too many arguments"],
    [["credentials", "copy", "jira"], "unknown command 'copy'"],
    [["local-packages"], "local-packages takes a folder of tarballs, or --off"],
    [["local-packages", "x", "--off"], "local-packages takes a folder of tarballs, or --off"],
    [["local-packages", "a", "b"], "too many arguments"],
    [["e2e", "--repeat", "0"], "--repeat takes a positive whole number"],
    [["e2e", "--repeat", "ten"], "--repeat takes a positive whole number"],
    [["plugin", "create", "widget", "x"], "Allowed choices are tool, cli, memory, context-strategy, channel, auth, directory, trace-sink, vector-index, conversation-store"],
    [["plugin", "create", "tool"], "missing required argument 'name'"],
    [["plugin", "create", "cli", "acme", "--cli-binary", "acme"], "a cli plugin needs --cli-binary, --cli-repo and --cli-version"],
    [["plugin", "create", "tool", "x", "--cli-binary", "acme"], "--cli-binary, --cli-repo and --cli-version are for a cli plugin"],
    [["plugin", "make", "tool", "x"], "unknown command 'make'"],
    [["agent-files", "x"], "too many arguments"],
  ])("mfw %p: %s", async (argv, message) => {
    const h = harness();
    expect(await h.run(...argv)).toBe(1);
    expect(h.err()).toContain(message);
    expect(h.calls).toEqual([]);
  });

  test("a typo suggests the command", async () => {
    const h = harness();
    await h.run("strat");
    expect(h.err()).toContain("Did you mean start?");
  });

  test("no command prints the help and exits 1", async () => {
    const h = harness();
    expect(await h.run()).toBe(1);
    expect(h.err()).toContain("Usage: mfw");
  });
});

describe("help", () => {
  const COMMANDS = ["create", "start", "stop", "restart", "logs", "repl", "shell", "reset", "credentials", "local-packages", "e2e", "plugin", "agent-files", "upgrade"];

  test("--help lists every command, exit 0", async () => {
    const h = harness();
    expect(await h.run("--help")).toBe(0);
    for (const c of COMMANDS) expect(h.out()).toContain(`  ${c}`);
  });

  test.each([...COMMANDS.map((c) => [c]), ["credentials", "setup"], ["credentials", "check"], ["credentials", "reset"], ["plugin", "create"]])(
    "mfw %s … --help describes it and runs nothing",
    async (...path) => {
      const h = harness();
      expect(await h.run(...path, "--help")).toBe(0);
      expect(h.out()).toContain(`Usage: mfw ${path.join(" ")}`);
      expect(h.calls).toEqual([]);
    },
  );
});

describe("plugin create --help", () => {
  test("lists every kind with what it is", async () => {
    const h = harness();
    await h.run("plugin", "create", "--help");
    expect(h.out()).toContain("  tool                typed tools the model calls");
    expect(h.out()).toContain("  conversation-store  where conversations are kept word for word");
  });
});

describe("upgrade", () => {
  test("mfw upgrade runs the upgrade, outside an app too", async () => {
    const h = harness({ appError: "Not inside a Mercury app" });
    expect(await h.run("upgrade")).toBe(0);
    expect(h.calls).toEqual([["upgrade"]]);
  });

  test("takes no arguments", async () => {
    const h = harness();
    expect(await h.run("upgrade", "0.30.0")).toBe(1);
    expect(h.err()).toContain("too many arguments");
    expect(h.calls).toEqual([]);
  });
});

describe("the commands of the app's packages", () => {
  const bench: PackageCommand = { name: "bench", package: "@mercury-fw/model-bench", script: "src/bin.ts", description: "measures models on agentic tasks", runsIn: "host", dev: true };
  const wifi: PackageCommand = { name: "guest-wifi", package: "@my-agent/plugin-guest-wifi", script: "wifi-cli.ts", description: "the guest network", runsIn: "container", dev: false };
  const packages = (over: Partial<AppPackageCommands> = {}): AppPackageCommands => ({ commands: [bench, wifi], problems: [], notInstalled: [], dependencies: [], ...over });

  test("mfw's own commands are what no package may take", async () => {
    const h = harness({ packages: packages() });
    await h.run("start");
    expect(h.builtIns[0]).toEqual(expect.arrayContaining(["create", "start", "credentials", "identity", "reset", "e2e", "plugin"]));
    expect(h.builtIns[0]).not.toContain("bench");
  });

  test("every argument after the name reaches the command untouched: options, --, values like flags", async () => {
    const h = harness({ packages: packages() });
    expect(await h.run("bench", "run", "jira", "--models", "a,b", "--", "-x", "--help")).toBe(0);
    expect(h.calls).toEqual([["packageCommand", bench, ["run", "jira", "--models", "a,b", "--", "-x", "--help"]]]);
  });

  test("--help after the name is the command's: it reaches the script", async () => {
    const h = harness({ packages: packages() });
    await h.run("guest-wifi", "--help");
    expect(h.calls).toEqual([["packageCommand", wifi, ["--help"]]]);
  });

  test("the command's exit code comes back", async () => {
    expect(await harness({ code: 3, packages: packages() }).run("bench")).toBe(3);
  });

  test("mfw --help lists them in a section of their own, with description and package", async () => {
    const h = harness({ packages: packages() });
    expect(await h.run("--help")).toBe(0);
    const help = h.out();
    const section = help.slice(help.indexOf("Commands from the app's packages:")).replace(/\s+/g, " ");
    expect(section).toContain("bench");
    expect(section).toContain("measures models on agentic tasks (@mercury-fw/model-bench)");
    expect(section).toContain("guest-wifi");
    expect(section).toContain("the guest network (@my-agent/plugin-guest-wifi)");
    expect(help.slice(0, help.indexOf("Commands from the app's packages:"))).not.toContain("bench");
  });

  test("outside an app there are none, and the help has no such section", async () => {
    const h = harness();
    expect(await h.run("--help")).toBe(0);
    expect(h.out()).not.toContain("Commands from the app's packages");
  });

  // mfw memory and mfw google-chat used to be mfw's own: whoever types them
  // learns where they went instead of a bare "unknown command".
  test.each([
    [["memory", "list"], "mfw memory is now mfw qdrant, which @mercury-fw/store-qdrant brings."],
    [["google-chat", "set-key", "key.json"], "mfw google-chat comes with @mercury-fw/channel-google-chat 0.14.0 or later: update it (bun update @mercury-fw/channel-google-chat)."],
  ])("%p, gone from mfw, says where it went", async (argv, hint) => {
    const h = harness({ packages: packages({ commands: [], dependencies: ["@mercury-fw/store-qdrant", "@mercury-fw/channel-google-chat"] }) });
    expect(await h.run(...argv)).toBe(1);
    expect(h.err()).toContain(`unknown command '${argv[0]}'`);
    expect(h.err()).toContain(hint);
    expect(h.calls).toEqual([]);
  });

  // The hint to update the channel is only right for an app that has it.
  test.each([
    ["an app without the channel", packages({ commands: [] })],
    ["outside an app", undefined],
  ])("google-chat in %s: no hint to update a channel it doesn't have", async (_case, found) => {
    const h = harness(found === undefined ? {} : { packages: found });
    expect(await h.run("google-chat", "set-key", "key.json")).toBe(1);
    expect(h.err()).toContain("unknown command 'google-chat'");
    expect(h.err()).not.toContain("update it");
  });

  test("an app manifest that can't be read is one clear error, exit 1, nothing run", async () => {
    const err: string[] = [];
    let ran = false;
    const code = await runProgram(
      ["start"],
      {
        create: async () => 0,
        upgrade: async () => 0,
        app: () => {
          ran = true;
          throw new Error("unreachable");
        },
        packageCommands: () => {
          throw new SyntaxError("JSON Parse error: Expected '}'");
        },
      },
      { writeOut: () => {}, writeErr: (s) => void err.push(s) },
    );
    expect(code).toBe(1);
    expect(err.join("")).toBe("Couldn't read the commands of the app's packages: JSON Parse error: Expected '}'\n");
    expect(ran).toBe(false);
  });

  test("a typo suggests a package's command too", async () => {
    const h = harness({ packages: packages() });
    await h.run("bnech");
    expect(h.err()).toContain("Did you mean bench?");
  });

  test("an unknown command names the dependencies not installed yet", async () => {
    const h = harness({ packages: packages({ commands: [wifi], notInstalled: ["@mercury-fw/model-bench"] }) });
    expect(await h.run("bench")).toBe(1);
    expect(h.err()).toContain("unknown command 'bench'");
    expect(h.err()).toContain("Not installed yet, so their commands aren't here: @mercury-fw/model-bench (run bun install)");
  });

  test("a problem in what the packages declare stops every command before anything runs", async () => {
    const problems = [`@acme/a and @acme/b both declare "sync"`, `@acme/c declares "start", one of mfw's own commands`];
    for (const argv of [["start"], ["bench", "run"], ["--help"]]) {
      const h = harness({ packages: packages({ problems }) });
      expect(await h.run(...argv)).toBe(1);
      expect(h.err()).toContain(`The app's packages declare mfw commands that can't be used:\n  ${problems[0]}\n  ${problems[1]}`);
      expect(h.calls).toEqual([]);
    }
  });
});
