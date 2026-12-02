# ADR-0009: Contextual AI images and pre-launch plan interest

- Status: Accepted (operator requests, 2026-12-02)
- Date: 2026-12-02

## Contextual images

Context: illustrations made the demo sites look "too fictional". ADR-0005 blocked AI images because there was no
OpenAI key.

Decision:
- Generate images with FLUX.1 [schnell] on Cloudflare Workers AI through a Worker binding: same account, no new
  vendor or key, about US$0.001 per image.
- Claude writes the scene briefs as part of content generation.
- Images are re-encoded to WebP in the Worker, stored in R2 like other assets and deployed with the site.
- Customer photos always take precedence.
- Gallery images that are AI-generated are labelled "Example image" and block live publishing until replaced
  or hidden. AI images must not pass as the business's own work (NZ Fair Trading Act; truthfulness rules).

Rejected: stock photo APIs. Unsplash's hotlinking, attribution and approval rules conflict with exportable,
self-contained sites, and stock photos are generic.

This supersedes ADR-0005 for site imagery. Logos stay deterministic vector compositions.

## Plan interest instead of checkout (pre-launch)

Decision:
- While the `plan_interest` flag is on, paid plans show "I'm interested" instead of Stripe checkout.
- The request carries an optional note, is protected by Turnstile (action `plan-interest`; hostname and action are
  verified server-side, and it fails closed without a secret outside local development) and is rate-limited
  (5 per user per hour).
- It's stored once per user and plan, audited, and emailed to `OPS_CONFIG.operatorEmail`. The recipient is kept in
  the secret, not in the public repo.
- Stripe checkout code stays in place for when the flag is turned off.
