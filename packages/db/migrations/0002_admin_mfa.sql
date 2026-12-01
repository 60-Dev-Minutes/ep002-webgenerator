-- Admin TOTP (RFC 6238) enforced by SiteForge itself, because passwordless magic-link sign-in has no second factor.
CREATE TABLE admin_totp (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  secret_enc TEXT NOT NULL,          -- AES-GCM, key derived from AUTH_SECRET (HKDF)
  verified_at TEXT,
  last_counter INTEGER NOT NULL DEFAULT 0,  -- replay protection
  created_at TEXT NOT NULL
);
-- Step-up: a fresh TOTP verification bound to one session, valid for a short window.
CREATE TABLE admin_stepups (
  session_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  verified_until TEXT NOT NULL
);
