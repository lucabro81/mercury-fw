/**
 * `bun run test:skillopt-adapter`: the tests of the model bench's SkillOpt
 * adapter, run inside the pinned SkillOpt
 * (they need uv). Kept out of `bun test`, which runs everywhere uv may not be.
 */
import { join } from "node:path";
import { ADAPTER_ENV, PYTHON_DIR, readPin, skilloptArgv } from "../packages/dev/model-bench/src/skillopt.ts";

const proc = Bun.spawn(skilloptArgv(await readPin(), ["-m", "unittest", "discover", "-s", join(PYTHON_DIR, "tests")]), { stdout: "inherit", stderr: "inherit", env: { ...process.env, ...ADAPTER_ENV } });
process.exitCode = await proc.exited;
