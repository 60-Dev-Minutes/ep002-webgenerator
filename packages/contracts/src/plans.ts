import { z } from "zod";

export const PLAN_CODES = ["free", "sponsored_starter", "starter", "business"] as const;
export const PlanCodeSchema = z.enum(PLAN_CODES);
export type PlanCode = z.infer<typeof PlanCodeSchema>;

export const CAPABILITIES = [
  "concepts",
  "demo_site",
  "cvi_view",
  "cvi_download_evaluation",
  "cvi_download_commercial",
  "cms_basic",
  "cms_full",
  "ai_edits",
  "live_hosting",
  "custom_domain",
  "domain_purchase",
  "source_export",
  "rights_assignment",
  "real_contact_forms",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Capability matrix (spec §2). Paid capabilities only come from reconciled payment entitlements. */
export const PLAN_CAPABILITIES: Record<PlanCode, readonly Capability[]> = {
  free: ["concepts", "demo_site", "cvi_view", "cms_basic", "ai_edits"],
  sponsored_starter: ["concepts", "demo_site", "cvi_view", "cvi_download_evaluation", "cms_basic", "cms_full", "ai_edits"],
  starter: ["concepts", "demo_site", "cvi_view", "cvi_download_commercial", "cms_basic", "cms_full", "ai_edits", "live_hosting", "custom_domain", "domain_purchase", "source_export", "rights_assignment", "real_contact_forms"],
  business: ["concepts", "demo_site", "cvi_view", "cvi_download_commercial", "cms_basic", "cms_full", "ai_edits", "live_hosting", "custom_domain", "domain_purchase", "source_export", "rights_assignment", "real_contact_forms"],
};

/** Indicative NZD display prices (minor units). Checkout uses server-configured Stripe price IDs instead. */
export const INDICATIVE_NZD_MONTHLY: Record<PlanCode, number | null> = { free: 0, sponsored_starter: 0, starter: 1900, business: 3900 };

export const EntitlementSourceSchema = z.enum(["free", "sponsored", "stripe", "admin_test"]);
export type EntitlementSource = z.infer<typeof EntitlementSourceSchema>;

export const RuntimeEnvironmentSchema = z.enum(["local", "staging", "demo", "production"]);
export type RuntimeEnvironment = z.infer<typeof RuntimeEnvironmentSchema>;

export interface EntitlementView {
  plan: PlanCode;
  sources: EntitlementSource[];
  capabilities: Capability[];
  environment: RuntimeEnvironment;
  /** True when entitlements come from Stripe test mode. They never authorize live publication/purchases. */
  testMode: boolean;
  credits: { balance: number };
  sponsorship: { status: "none" | "active" | "grace" | "expired"; validUntil: string | null };
}

export function capabilitiesFor(plans: PlanCode[]): Capability[] {
  const set = new Set<Capability>();
  for (const p of plans) PLAN_CAPABILITIES[p].forEach((c) => set.add(c));
  return CAPABILITIES.filter((c) => set.has(c));
}
