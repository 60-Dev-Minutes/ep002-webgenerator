declare namespace Cloudflare {
  interface Env extends import("../src/env.js").ApiEnv {
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
