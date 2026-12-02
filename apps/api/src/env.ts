import type { JobsService } from "../../jobs/src/index.js";
import type { SendEmailBinding } from "@siteforge/providers";

/**
 * Bindings for the API Worker (see wrangler.jsonc). Kept in sync with the config by the
 * `env-bindings` test, which loads the wrangler config and checks every binding name exists here.
 */
export interface ApiEnv {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  JOBS: Service<JobsService>;
  EMAIL: SendEmailBinding;
  ENVIRONMENT: "local" | "staging" | "demo" | "production";
  APP_ORIGIN: string;
  PUBLIC_API_ORIGIN: string;
  EMAIL_FROM: string;
  STRIPE_PRICE_STARTER: string;
  STRIPE_PRICE_BUSINESS: string;
  /** Public Turnstile site key (empty locally → captcha disabled). */
  TURNSTILE_SITE_KEY?: string;
  // Secrets
  AUTH_SECRET: string;
  PREVIEW_SIGNING_KEY?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SUBSCRIBER_HMAC_KEY?: string;
  OPS_CONFIG?: string;
  TURNSTILE_SECRET_KEY?: string;
}

export interface Vars {
  requestId: string;
  user: { id: string; email: string; emailVerified: boolean; name: string; twoFactorEnabled?: boolean | null } | null;
  session: { id: string; createdAt: Date; expiresAt: Date } | null;
  tenantId: string;
}

export type AppContext = { Bindings: ApiEnv; Variables: Vars };
