# ADR-0008: Staging operating decisions (operator, 2026-12-02)

- Status: Accepted
- Date: 2026-12-02

1. **One shared Cloudflare API token** for deploys, Pages, Registrar sandbox, DNS and Turnstile is acceptable for
   this project in its current (demo/staging) state. The split into least-privilege tokens (deploy / Pages /
   Registrar) is recorded as a pre-production task, not a staging requirement.
2. **Sign-in emails go to the address the user enters.** `OPS_CONFIG.emailAllowlist = null` (no restriction) and
   `public_signup` is enabled on staging. Abuse controls stay in place: Turnstile on magic-link sign-in, per-IP rate
   limits (5 per 5 minutes on the magic-link endpoint), per-tenant AI caps plus the global NZ$50/day cap, and
   free allowances per tenant.
3. **Promo material** uses a fictional business ("Harbourline Builders") generated through the real staging
   pipeline. The recording tools are `tests/e2e/promo/record-promo.mjs` and `compose-promo.mjs`. The video
   itself is shared out-of-band (not committed).
