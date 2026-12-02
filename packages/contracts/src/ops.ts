import { z } from "zod";

/**
 * Operational limits. Real values are supplied through the OPS_CONFIG secret (JSON) per environment, so
 * private tuning values are not committed. Code defaults are conservative. AI spend fails closed when the
 * FX rate is missing or stale.
 */
export const OpsConfigSchema = z
  .object({
    dailyAiCapNzdMinor: z.number().int().nonnegative().default(0),
    /** USD per 1 NZD, approved by the operator, with the date it was approved. */
    fxUsdPerNzd: z.number().positive().nullable().default(null),
    fxDate: z.iso.date().nullable().default(null),
    fxMaxAgeDays: z.number().int().positive().default(35),
    /** Per-tenant daily AI cap in USD (protects the shared budget). */
    tenantDailyAiCapUsd: z.number().positive().default(3),
    maxJobsPerTenant: z.number().int().positive().default(1),
    maxJobsGlobal: z.number().int().positive().default(2),
    freeProjectsPerAccount: z.number().int().positive().default(1),
    previewDaysFree: z.number().int().positive().default(7),
    previewDaysSponsored: z.number().int().positive().default(30),
    sponsoredInitialCredits: z.number().int().nonnegative().default(1),
    freeInitialCredits: z.number().int().nonnegative().default(1),
    uploadMaxBytes: z.number().int().positive().default(10 * 1024 * 1024),
    projectUploadMaxBytes: z.number().int().positive().default(50 * 1024 * 1024),
    uploadMaxPixels: z.number().int().positive().default(25_000_000),
    pagesProjectReserve: z.number().int().nonnegative().default(10),
    pagesProjectLimit: z.number().int().positive().default(100),
    formSubmissionsPerMinutePerIp: z.number().int().positive().default(5),
    enquiryRetentionDays: z.number().int().positive().default(90),
    subscriberSnapshotStaleDays: z.number().int().positive().default(14),
    subscriberGraceDays: z.number().int().positive().default(7),
    exportGraceDays: z.number().int().positive().default(30),
    /** Staging/demo: only these addresses receive email. null = no restriction (production only). */
    emailAllowlist: z.array(z.string()).nullable().default([]),
    /** Operator inbox for internal notifications (plan interest). Kept in the secret, not in the public repo. */
    operatorEmail: z.email().nullable().default(null),
    /** Platform-owned hostnames that customers may never attach. */
    platformDomains: z.array(z.string()).default(["kratt.nz"]),
    /** Operator-controlled test hostnames exempt from the reserved list. Ignored in production. */
    allowedTestHostnames: z.array(z.string()).default([]),
  })
  .strict();
export type OpsConfig = z.infer<typeof OpsConfigSchema>;

export function parseOpsConfig(raw: string | undefined): OpsConfig {
  if (!raw) return OpsConfigSchema.parse({});
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("OPS_CONFIG is not valid JSON (check shell quoting when setting the secret)");
  }
  const r = OpsConfigSchema.safeParse(json);
  if (!r.success) throw new Error(`OPS_CONFIG is invalid: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return r.data;
}

/** Daily AI cap in USD micro-dollars, or 0 (fail closed) if FX is missing or stale. */
export function dailyAiCapMicros(c: OpsConfig, now = new Date()): { capMicros: number; reason?: string } {
  if (!c.fxUsdPerNzd || !c.fxDate) return { capMicros: 0, reason: "FX rate not configured" };
  const ageDays = (now.getTime() - new Date(c.fxDate + "T00:00:00Z").getTime()) / 86_400_000;
  if (ageDays > c.fxMaxAgeDays) return { capMicros: 0, reason: "FX rate is stale" };
  return { capMicros: Math.floor((c.dailyAiCapNzdMinor / 100) * c.fxUsdPerNzd * 1_000_000) };
}

export const FLAGS = [
  "ai_generation", // kill switch for all AI calls
  "deployments", // Pages deployments
  "public_signup", // new accounts
  "email_delivery",
  "stripe_checkout",
  "registrar_sandbox",
  "registrar_live", // real domain purchases (requires separate operator approval)
  "custom_domains",
  "live_publishing",
  "real_contact_forms",
  "plan_interest", // paid plans collect "register interest" instead of Stripe checkout
  "ai_images", // contextual AI images (Workers AI) instead of abstract illustrations
] as const;
export type Flag = (typeof FLAGS)[number];
