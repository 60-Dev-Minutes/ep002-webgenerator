# ADR-0006: Authentication, draft previews and visual-editor isolation

- Status: Accepted
- Date: 2026-12-02

## Decision
- **Better Auth 1.7** on D1 with passwordless **magic links**. Following a link verifies the email address. Cookies
  are host-only, `HttpOnly`, `Secure`, `SameSite=Lax`, prefixed `sf`. Rate limits are stored in D1, keyed on
  `cf-connecting-ip`. The service refuses to start if `AUTH_SECRET` is missing. When public signup is closed, the
  response stays uniform, so it can't be used to discover which accounts exist.
- **Admin** is a separate `platform_admins` role, invisible to everyone else (404), and requires TOTP 2FA. Mutations
  need a session less than 10 minutes old and are audited. There is no impersonation.
- **Draft previews** are rendered on request at `/preview/<signed-token>/…`. The token is an HMAC over
  tenant, revision and expiry, and lasts 15 minutes. Responses carry `Content-Security-Policy: sandbox allow-scripts`,
  so the draft runs in an **opaque origin**: it can't read dashboard cookies or call the API as the user, even if
  opened directly. The dashboard iframe uses `sandbox="allow-scripts"` as well.
- **Visual editor bridge:** the editor-only script posts typed messages `{sf:1,type:"select",section,field}` to the
  dashboard origin. The dashboard accepts a message only if `event.source` is the preview iframe's window and it
  passes the schema check. (`event.origin` is `"null"` for opaque origins, so window identity is the check.)
- **Deployed demo sites** never contain the editor bridge, CMS metadata or credentials. They are `noindex`
  (meta tag + `X-Robots-Tag`), have a strict CSP (`script-src 'self'`, no inline code) and a demo banner. Their
  forms are simulated.
