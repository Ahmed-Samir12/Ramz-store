# ADR-003: Server-rendered Pug, vanilla JS and cookie sessions

- **Status:** Accepted, 2026-10-28. **Partly superseded by [ADR-018](0018-react-client-with-vite.md) on 2026-11-03:** the Pug templates, the nonce-based CSP and the CSRF fields in HTML forms are replaced by the React client. Still in force: Redis cookie sessions, the cookie flags, CSRF protection on every state-changing request, and no tokens in browser storage. The rest of this record is kept as history.
- **Decision:** Pug templates with small vanilla JS scripts for enhancement only. Sessions are stored in Redis; cookies are `HttpOnly`, `Secure` (production) and `SameSite=Lax`. CSRF token on every state-changing request. Nonce-based Content Security Policy with no inline styles.
- **Pros:** smaller attack surface than a SPA with JWT, no tokens in browser storage, simple to host, works well with Arabic RTL pages.
- **Cons:** less interactive UI, more full-page loads, vanilla JS can get messy, Redis becomes a login dependency.
- **What can go wrong:** XSS through unescaped Pug output (`!{}`, `!=`). Mitigation: `test/pug-safety.test.js` fails the build if raw output appears in a template.
- **Implementation notes (M0):**
  - Anonymous visitors get a session cookie only when a form renders a CSRF token, because tokens are bound to the session id.
  - `csrfToken` is a **function** (`csrfToken()` in templates). A plain value or getter on `res.locals` is copied by Express on every render, which created a session for every page view. An automated test caught this.
  - CSRF cookie uses `SameSite=Strict`; the session cookie uses `Lax` so a client returning from the payment page stays logged in.
  - Production cookie names use the `__Host-` prefix.
  - After login (T1.4) the session id must be regenerated and the CSRF token re-issued.
- **Revisit when:** the UI needs rich interactivity.
