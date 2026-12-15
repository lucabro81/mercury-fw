/**
 * Cleans the environment as it's imported. `bin.ts` imports it before
 * anything else, so no module, of the bench, of Mercury or of a suite, reads
 * a variable of the app's as it loads.
 */
import { cleanEnv } from "./clean-env.ts";

cleanEnv();
