import type { JobsEnv } from "../src/index.js";
import type { D1Migration } from "cloudflare:test";
declare global {
  namespace Cloudflare {
    interface Env extends JobsEnv {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
export {};
