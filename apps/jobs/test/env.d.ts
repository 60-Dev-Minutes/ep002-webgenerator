declare namespace Cloudflare {
  interface Env extends import("../src/index.js").JobsEnv {
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
