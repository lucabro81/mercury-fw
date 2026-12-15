/**
 * What a suite is written with: its contract (`defineSuite`, the types) and
 * what its own tests use, the fake CLI its fixtures answer through and the
 * selection that refuses malformed tasks. The bench itself is run, not
 * imported: `mfw bench`.
 */
export {
  defineSuite,
  type Bench,
  type Call,
  type Composition,
  type Expect,
  type Fixture,
  type FixtureCall,
  type Fixtures,
  type Run,
  type RunCli,
  type Split,
  type Suite,
  type SuiteRun,
  type Task,
  type TurnText,
} from "./src/contract.ts";
export { createFakeCli } from "./src/fixtures.ts";
export { selectTasks } from "./src/harness.ts";
