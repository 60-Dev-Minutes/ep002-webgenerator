import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { fileURLToPath } from "node:url";

// Fake Stripe API: tests register subscription objects via https://stripe-fake.test/__set, the Worker's
// Stripe client then reads them from api.stripe.com. Runs in Node (miniflare outboundService).
const subs = new Map<string, unknown>();
async function outbound(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname === "stripe-fake.test" && url.pathname === "/__set") {
    const body = (await request.json()) as { id: string; sub: unknown };
    subs.set(body.id, body.sub);
    return new Response("ok");
  }
  if (url.hostname === "api.stripe.com") {
    const m = url.pathname.match(/^\/v1\/subscriptions\/([\w]+)$/);
    if (m && subs.has(m[1]!)) return Response.json(subs.get(m[1]!));
    return Response.json({ error: { message: "not found in fake" } }, { status: 404 });
  }
  return new Response("blocked in tests", { status: 599 });
}

const JOBS_STUB = `
import { WorkerEntrypoint } from "cloudflare:workers";
export class JobsService extends WorkerEntrypoint {
  async startJob(id) { return { started: true, workflowId: id }; }
  async cancelJob() {}
  async providerModes() { return { text: "fixture", deploy: "fixture", registrar: "fixture", pngExport: true }; }
  async domainSearch(q) { return [{ domain: q + ".com", registrable: true, tier: "standard", currency: "USD", registrationCost: "10.44", renewalCost: "10.44" }]; }
  async domainCheck(d) { return d.map((x) => ({ domain: x, registrable: !x.startsWith("taken"), tier: "standard", currency: "USD", registrationCost: "10.44", renewalCost: "10.44" })); }
  async domainRegister() { return { state: "registered" }; }
  async domainRegistrationStatus() { return { state: "succeeded" }; }
  async txtRecords(name) { return name.includes("proven") ? ["siteforge-verify=TESTTOKEN"] : []; }
  async customDomainAssociate() { return { status: "active", sslStatus: "active" }; }
  async customDomainStatus() { return { status: "active", sslStatus: "active" }; }
  async customDomainDetach() {}
}
export default { fetch() { return new Response("stub"); } };
`;

export default defineConfig(async () => {
  const migrations = await readD1Migrations(fileURLToPath(new URL("../../packages/db/migrations", import.meta.url)));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            AUTH_SECRET: "test-auth-secret-0123456789abcdef0123456789abcdef",
            PREVIEW_SIGNING_KEY: "test-preview-key-0123456789abcdef0123456789abcdef",
            STRIPE_SECRET_KEY: "sk_test_fake",
            STRIPE_WEBHOOK_SECRET: "whsec_testsecret",
            SUBSCRIBER_HMAC_KEY: "test-hmac-key-0123456789abcdef",
            STRIPE_PRICE_STARTER: "price_starter_test",
            STRIPE_PRICE_BUSINESS: "price_business_test",
            OPS_CONFIG: JSON.stringify({ operatorEmail: "ops@example.test" }),
          },
          outboundService: outbound,
          workers: [{ name: "siteforge-jobs", modules: true, script: JOBS_STUB, compatibilityDate: "2026-11-30" }],
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"], testTimeout: 30_000 },
  };
});
