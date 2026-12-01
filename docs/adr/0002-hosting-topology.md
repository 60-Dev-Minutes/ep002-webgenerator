# ADR-0002: Hosting topology and origins

- Status: Accepted
- Date: 2026-12-02

## Decision
| Component | Runtime | Origin |
|---|---|---|
| Dashboard (static SPA) + control API + auth | One Worker (`siteforge-api`) with Workers Static Assets | `siteforge.kratt.nz` (staging: `siteforge-staging.kratt.nz` or `*.workers.dev`) |
| Jobs: Workflows, queue consumer, cron reconciliation | Worker `siteforge-jobs` (service binding from API) | no public routes |
| Public forms / analytics intake | Worker `siteforge-public` | separate hostname, e.g. `forms.siteforge.kratt.nz` |
| Generated customer sites | Cloudflare Pages Direct Upload, one project per site | `*.pages.dev` (demo), customer domain (live) |

Rationale:
- Serving the dashboard and API from **one origin** means session cookies can be `HttpOnly; Secure; SameSite=Lax`,
  host-only (no `Domain=` attribute), with no CORS on credentialed routes. CSRF protection then comes from origin
  checks plus SameSite.
- Customer sites live on **different registrable domains** (`pages.dev` / customer domains), so they can never
  receive dashboard cookies.
- The public intake runs as a separate Worker with no session handling and least-privilege code paths, so a bug
  there can't reach the authenticated control plane.
- D1, R2, Queues and Workflows are reached through bindings. Pages deployment and Registrar have no bindings, so they
  are called via the REST API with **separately scoped** tokens that exist only in the jobs Worker.
