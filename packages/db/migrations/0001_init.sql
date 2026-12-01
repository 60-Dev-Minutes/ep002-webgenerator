-- SiteForge initial schema (D1 / SQLite). Forward-only.
-- Conventions: TEXT ids (prefixed ULIDs), UTC ISO-8601 timestamps as TEXT, money as INTEGER minor units + currency.
-- D1 has no row-level security: every customer table carries tenant_id and every repository query filters on it.

-- ---------- Better Auth managed tables ----------
CREATE TABLE "user" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "emailVerified" INTEGER NOT NULL DEFAULT 0,
  "image" TEXT,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL,
  "twoFactorEnabled" INTEGER DEFAULT 0
);
CREATE TABLE "session" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "expiresAt" DATE NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);
CREATE INDEX "session_userId_idx" ON "session"("userId");
CREATE TABLE "account" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" DATE,
  "refreshTokenExpiresAt" DATE,
  "scope" TEXT,
  "password" TEXT,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL
);
CREATE INDEX "account_userId_idx" ON "account"("userId");
CREATE TABLE "verification" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expiresAt" DATE NOT NULL,
  "createdAt" DATE NOT NULL,
  "updatedAt" DATE NOT NULL
);
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");
CREATE TABLE "twoFactor" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "secret" TEXT NOT NULL,
  "backupCodes" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "verified" INTEGER DEFAULT 1,
  "failedVerificationCount" INTEGER DEFAULT 0,
  "lockedUntil" DATE
);
CREATE INDEX "twoFactor_userId_idx" ON "twoFactor"("userId");

-- ---------- Tenancy ----------
CREATE TABLE tenants (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  created_at TEXT NOT NULL
);
CREATE TABLE memberships (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);
CREATE UNIQUE INDEX memberships_user_owner ON memberships(user_id) WHERE role = 'owner';
-- Platform staff are separate from tenant roles. Admin routes also require 2FA and recent re-auth.
CREATE TABLE platform_admins (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','support_read')),
  created_at TEXT NOT NULL
);

-- ---------- Projects ----------
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','concepts_pending','concepts_ready','selected','building','demo_ready','commercial_ready','live','suspended','archived')),
  questionnaire_version INTEGER NOT NULL DEFAULT 0,
  concept_snapshot_id TEXT,
  selected_concept_id TEXT,
  active_demo_revision_id TEXT,
  active_live_revision_id TEXT,
  head_revision_version INTEGER NOT NULL DEFAULT 0,
  public_site_id TEXT NOT NULL UNIQUE,
  ownership_grant_id TEXT,
  expires_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, slug),
  UNIQUE (tenant_id, id)
);
CREATE INDEX projects_tenant_status ON projects(tenant_id, status);
CREATE INDEX projects_expiry ON projects(expires_at) WHERE expires_at IS NOT NULL;

-- Draft (mutable, autosaved) questionnaire + immutable submitted snapshots.
CREATE TABLE questionnaire_drafts (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, project_id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);
CREATE TABLE questionnaire_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  schema_version INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  data_hash TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, project_id, version),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('logo','photo','reference','generated','brand')),
  storage_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  width INTEGER,
  height INTEGER,
  original_name TEXT,
  licence TEXT NOT NULL DEFAULT 'customer-supplied',
  source TEXT NOT NULL CHECK (source IN ('upload','ai','platform')),
  scan_status TEXT NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','accepted','rejected')),
  rejection_reason TEXT,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','approved_public')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);
CREATE INDEX assets_project ON assets(tenant_id, project_id) WHERE deleted_at IS NULL;

CREATE TABLE concepts (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL REFERENCES questionnaire_snapshots(id),
  batch_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal BETWEEN 1 AND 3),
  brief_json TEXT NOT NULL,
  desktop_key TEXT NOT NULL,
  mobile_key TEXT NOT NULL,
  generation_job_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('ai','fixture')),
  created_at TEXT NOT NULL,
  UNIQUE (batch_id, ordinal),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);
CREATE INDEX concepts_project ON concepts(tenant_id, project_id, created_at);

CREATE TABLE brand_kits (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  concept_id TEXT NOT NULL REFERENCES concepts(id),
  status TEXT NOT NULL CHECK (status IN ('building','ready','failed')),
  manifest_json TEXT,
  zip_key TEXT,
  template_version INTEGER NOT NULL,
  prompt_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);

CREATE TABLE site_revisions (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  parent_revision_id TEXT,
  site_json TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('generation','cms','ai_edit','rollback','translation')),
  validation TEXT NOT NULL CHECK (validation IN ('valid','invalid')),
  artifact_hash TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, project_id, version),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);

CREATE TABLE deployments (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  revision_id TEXT NOT NULL REFERENCES site_revisions(id),
  environment TEXT NOT NULL CHECK (environment IN ('demo','live')),
  intent_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('requested','allocating','uploading','verifying','ready','failed')),
  provider TEXT NOT NULL CHECK (provider IN ('cloudflare_pages','fixture')),
  provider_project TEXT,
  provider_deployment_id TEXT,
  url TEXT,
  artifact_key TEXT,
  artifact_hash TEXT,
  failure_class TEXT,
  failure_message TEXT,
  is_rollback INTEGER NOT NULL DEFAULT 0,
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);
CREATE INDEX deployments_project ON deployments(tenant_id, project_id, created_at);
-- At most one in-flight deployment per project + environment.
CREATE UNIQUE INDEX deployments_one_inflight ON deployments(project_id, environment) WHERE status IN ('requested','allocating','uploading','verifying');

-- Pages project capacity (one Pages project per site initially).
CREATE TABLE pages_projects (
  name TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('demo','live')),
  status TEXT NOT NULL CHECK (status IN ('reserved','active','deleting','deleted')),
  subdomain TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (project_id, environment)
);

-- ---------- Jobs, outbox ----------
CREATE TABLE jobs (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT,
  kind TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','waiting','succeeded','failed','cancelled')),
  workflow_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  progress_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  error_code TEXT,
  error_message TEXT,
  reservation_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  lease_until TEXT,
  next_retry_at TEXT,
  UNIQUE (tenant_id, kind, idempotency_key)
);
CREATE INDEX jobs_tenant_active ON jobs(tenant_id, status) WHERE status IN ('queued','running','waiting');
CREATE INDEX jobs_due ON jobs(status, next_retry_at);
CREATE TABLE job_steps (
  job_id TEXT NOT NULL REFERENCES jobs(id),
  step TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','succeeded','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  output_ref TEXT,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  PRIMARY KEY (job_id, step)
);
CREATE TABLE outbox (
  id TEXT PRIMARY KEY NOT NULL,
  topic TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX outbox_pending ON outbox(status, created_at);

-- ---------- Plans, entitlements, credits, costs ----------
CREATE TABLE entitlements (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  plan TEXT NOT NULL CHECK (plan IN ('free','sponsored_starter','starter','business')),
  source TEXT NOT NULL CHECK (source IN ('free','sponsored','stripe','admin_test')),
  environment TEXT NOT NULL CHECK (environment IN ('local','staging','demo','production')),
  test_mode INTEGER NOT NULL DEFAULT 0,
  provider_ref TEXT,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  grace_until TEXT,
  status TEXT NOT NULL CHECK (status IN ('active','grace','expired','revoked')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX entitlements_tenant ON entitlements(tenant_id, status);
CREATE UNIQUE INDEX entitlements_provider_ref ON entitlements(source, provider_ref) WHERE provider_ref IS NOT NULL;

-- Append-only credit ledger. Balance = SUM(delta). Never negative (enforced by conditional insert).
CREATE TABLE credit_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  operation_key TEXT NOT NULL UNIQUE,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  job_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX credit_ledger_tenant ON credit_ledger(tenant_id);

-- Budget reservations (AI spend) in USD micro-dollars. Reserve -> settle/release.
CREATE TABLE budget_reservations (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  job_id TEXT,
  operation_key TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,
  reserved_micros INTEGER NOT NULL CHECK (reserved_micros >= 0),
  settled_micros INTEGER,
  status TEXT NOT NULL CHECK (status IN ('reserved','settled','released')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX budget_reservations_day ON budget_reservations(day, status);

CREATE TABLE cost_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  job_id TEXT,
  operation_key TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK (category IN ('ai_text','ai_image','infra','email','domain')),
  provider TEXT NOT NULL,
  model TEXT,
  stage TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  images INTEGER,
  cost_micros INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  estimated INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX cost_ledger_day ON cost_ledger(created_at);

-- Runtime flags (kill switches). Deny by default when a row is missing.
CREATE TABLE feature_flags (
  key TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL,
  reason TEXT,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ---------- Sponsorship ----------
CREATE TABLE subscriber_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  as_of TEXT NOT NULL,
  row_count INTEGER NOT NULL,
  rejected_count INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('importing','active','superseded','failed')),
  is_fixture INTEGER NOT NULL DEFAULT 0,
  imported_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_at TEXT
);
CREATE TABLE subscriber_digests (
  snapshot_id TEXT NOT NULL REFERENCES subscriber_snapshots(id),
  email_hmac TEXT NOT NULL,
  eligibility TEXT NOT NULL CHECK (eligibility IN ('free','paid','comp')),
  PRIMARY KEY (snapshot_id, email_hmac)
);
CREATE TABLE subscriber_matches (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  snapshot_id TEXT NOT NULL REFERENCES subscriber_snapshots(id),
  matched_at TEXT NOT NULL,
  entitlement_id TEXT NOT NULL REFERENCES entitlements(id),
  PRIMARY KEY (tenant_id, snapshot_id)
);

-- ---------- Billing ----------
CREATE TABLE billing_customers (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  environment TEXT NOT NULL,
  stripe_customer_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, environment)
);
CREATE TABLE payment_orders (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  kind TEXT NOT NULL CHECK (kind IN ('subscription','domain')),
  plan TEXT,
  idempotency_key TEXT NOT NULL,
  stripe_checkout_session_id TEXT UNIQUE,
  stripe_subscription_id TEXT,
  amount_minor INTEGER,
  currency TEXT,
  status TEXT NOT NULL CHECK (status IN ('created','pending','paid','failed','cancelled','refunded','disputed')),
  environment TEXT NOT NULL,
  test_mode INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, idempotency_key)
);
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  stripe_subscription_id TEXT NOT NULL UNIQUE,
  stripe_customer_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  latest_event_created INTEGER NOT NULL DEFAULT 0,
  environment TEXT NOT NULL,
  test_mode INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE provider_events (
  id TEXT PRIMARY KEY NOT NULL,           -- provider event id (dedupe key)
  provider TEXT NOT NULL,
  type TEXT NOT NULL,
  created_unix INTEGER NOT NULL,
  livemode INTEGER NOT NULL,
  object_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('received','processed','ignored','failed')),
  error TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT
);

CREATE TABLE rights_grants (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  payment_ref TEXT NOT NULL,
  environment TEXT NOT NULL,
  test_mode INTEGER NOT NULL,
  asset_manifest_json TEXT NOT NULL,
  effective_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (project_id, payment_ref),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);

-- ---------- Domains ----------
CREATE TABLE domains (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  hostname TEXT NOT NULL,            -- normalized ASCII (punycode), lower-case
  display_hostname TEXT NOT NULL,    -- Unicode form
  source TEXT NOT NULL CHECK (source IN ('registered','external')),
  status TEXT NOT NULL CHECK (status IN ('pending_verification','verified','dns_pending','tls_pending','active','detached','failed')),
  verification_token TEXT NOT NULL,
  zone_ref TEXT,
  provider_ref TEXT,
  ssl_status TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  detached_at TEXT,
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);
-- A hostname can only be actively mapped once across all tenants.
CREATE UNIQUE INDEX domains_active_hostname ON domains(hostname) WHERE status <> 'detached' AND status <> 'failed';

CREATE TABLE domain_orders (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  hostname TEXT NOT NULL,
  display_hostname TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  quote_json TEXT NOT NULL,
  quote_expires_at TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_mode TEXT NOT NULL CHECK (provider_mode IN ('sandbox','live','fixture')),
  provider_order_ref TEXT,
  consent_json TEXT,
  payment_order_id TEXT,
  failure_message TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)
);

-- ---------- Public data plane ----------
CREATE TABLE enquiries (
  id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  locale TEXT,
  payload_json TEXT NOT NULL,
  consent_text_hash TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('stored','delivered','failed','suppressed')),
  created_at TEXT NOT NULL,
  retention_expires_at TEXT NOT NULL
);
CREATE INDEX enquiries_project ON enquiries(tenant_id, project_id, created_at);
CREATE INDEX enquiries_retention ON enquiries(retention_expires_at);

CREATE TABLE analytics_daily (
  project_id TEXT NOT NULL,
  day TEXT NOT NULL,
  route TEXT NOT NULL,
  locale TEXT NOT NULL,
  pageviews INTEGER NOT NULL DEFAULT 0,
  events INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, day, route, locale)
);

-- Fixed-window rate limit counters (public intake, signup).
CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);

-- ---------- Audit ----------
CREATE TABLE audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','admin','service','provider')),
  actor_id TEXT,
  tenant_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success','denied','failure')),
  request_id TEXT,
  detail_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_tenant ON audit_events(tenant_id, created_at);

-- Better Auth database-backed rate limiting (Worker isolates don't share memory).
CREATE TABLE "rateLimit" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "key" TEXT NOT NULL UNIQUE,
  "count" INTEGER NOT NULL,
  "lastRequest" INTEGER NOT NULL
);
