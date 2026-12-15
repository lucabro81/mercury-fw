#!/usr/bin/env bun
/**
 * What `mfw bench` runs. It runs with a throwaway home: composing
 * Mercury links the plugins' CLI logins into the home folder, and a training
 * run must never touch the real one. git and
 * `train`'s run of uv get the real one back: the person's git settings are
 * there, and uv's cache and Pythons.
 */
import "./clean-env-first.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appDir } from "./app.ts";
import { compareCommand, realDeps, runCommand } from "./main.ts";
import { runProgram } from "./program.ts";
import { realTrainDeps, trainCommand } from "./train.ts";

const app = appDir();
const realHome = process.env.HOME;
const home = mkdtempSync(join(tmpdir(), "model-bench-home-"));
process.env.HOME = home;
try {
  process.exitCode = await runProgram(process.argv.slice(2), {
    run: (opts) => runCommand(opts, realDeps(app, realHome)),
    compare: (opts) => compareCommand(opts, realDeps(app, realHome)),
    train: (opts) => trainCommand(opts, realTrainDeps(app, realHome)),
  });
} finally {
  rmSync(home, { recursive: true, force: true });
}
