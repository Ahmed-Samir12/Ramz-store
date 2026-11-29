# ADR-021: Staff sessions, authorization source and CSRF

- **Status:** Accepted. Written on 2026-11-29 for decisions implemented in T1.4 and T1.5; the source code already cites this number (`staff-session.js`).
- **Milestone:** M1

## Context

The staff area needs login state for employees and admins. Customers have no login. Staff computers in offices are shared, so nothing sensitive may stay in the browser (ADR-018). ADR-013 sets the security baseline.

## Decision

1. **Server-side sessions, not JWT.** The browser gets a random session id in a cookie; the data lives in Redis (`connect-redis`, prefix `rz:sess:`, TTL 8 hours).
2. **Cookie attributes:** name `rz.sid` (`__Host-rz.sid` in production), `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production, expires after 8 hours. The `__Host-` prefix makes browsers insist on Secure, `Path=/` and no `Domain`. `resave` and `saveUninitialized` are `false`. `GET /api/v1/csrf` does create an anonymous session, because the CSRF token is tied to the session id.
3. **The session holds two things only:** `staffId` and `authenticatedAt`.
4. **Authorization comes from the database on every request.** `requireStaff` loads the employee; role, branch, `active` and `mustChangePassword` are never taken from the session. A deactivated employee or a changed role takes effect on the next request. `requireRole` / `requireAdmin` and `requirePasswordChanged` fail closed (anything other than an explicit `mustChangePassword === false` counts as "must change").
5. **Absolute lifetime of 8 hours, checked twice:** the cookie expires in the browser, and `isSessionFresh` makes the server refuse a session older than 8 hours since login, so a copied cookie is useless too. There is no idle timeout.
6. **New session id at login and at password change** (`session.regenerate()`): an id known before the login is dead after it (session fixation). If `regenerate` fails, nothing is stored; if saving fails, the half-made session is destroyed and the request fails, so nobody is left half logged in.
7. **A password change or reset sets `passwordChangedAt`.** `requireStaff` rejects every session whose `authenticatedAt` is older, so a thief holding a temporary password is thrown out when the owner changes it (ADR-022). The browser that made the change gets a new session.
8. **Logout destroys the session in the store** and clears both cookies with the same attributes they were set with. It is safe to call twice or without a session (204), and it needs the CSRF token.
9. **CSRF: double-submit token tied to the session id** (`csrf-csrf`). The token comes from `GET /api/v1/csrf` and is sent in the `X-CSRF-Token` header on every POST, PUT, PATCH and DELETE. The CSRF cookie is `HttpOnly`, `SameSite=Strict`, `Secure` in production. Login and change-password return a new token because the old one dies with the old session id; the client stores it with `setCsrfToken` (ADR-023). `/webhooks/` is the only skipped prefix.

## Pros

- Instant revocation: destroying the Redis entry or deactivating the account ends access at once; nothing to wait out.
- The browser holds only an opaque id. No token or role in `localStorage` that an XSS bug could steal.
- Authorization cannot go stale: the database is the single source.
- Fixation and CSRF-after-login are closed by design, and tested.

## Cons

- Every protected request costs one Redis read and one database read.
- Redis is a hard dependency of staff login (ADR-016). If it is down, nobody can log in.
- The absolute 8 hours cannot be extended by activity: staff log in again after a long shift.
- The client must fetch and keep a CSRF token, and replace it after login and password change.

## What can go wrong

- Someone puts the role or branch into the session "for speed": privileges then go stale after a change. Keep the session at two fields.
- A new staff route is mounted without `requireStaff` or without `requirePasswordChanged`: a temporary password would work there. Tests must cover each new route.
- `TRUST_PROXY=0` in production behind a TLS proxy: with `Secure` cookies the session cookie is silently not set, so login "works" and nobody stays logged in (only a warning today).
- The CSRF regeneration after login deletes the cookie from `req.cookies` to force a new token, which relies on library behaviour; a library upgrade can break it (the tests would fail).

## Known gaps (from the code review of 2026-11-25)

- No idle timeout for admins (M8); consider 30 minutes rolling or the current password for `reset-password`.
- `express-session` takes a single secret: no rotation without logging everyone out. Use `secret: [current, previous]`.
- The CSRF token is also accepted from the request body (`_csrf`). It is a JSON API; the header is enough, and the body fallback should be removed (M7). `csrf-csrf` has an official `overwrite: true` option to replace the cookie deletion.
- The audit log has no login or logout events, only log lines (M9).

## Alternatives considered

- **JWT in a cookie or header:** no instant revocation and the role would live in a token; rejected.
- **Cookie-session (data in the cookie):** the data leaves the server; rejected.
- **Token in `localStorage`:** readable by any XSS bug and kept on shared computers; rejected.
- **`SameSite` alone instead of a CSRF token:** one browser-behaviour bug away from failure; the token is the second layer.

## Tests

- `server/test/staff-auth.test.js`: fixation (an id planted before login is dead after it), the old CSRF token stops working, garbage and forged cookies, deactivation and role change on the next request, the 8-hour limit, logout (server-side destroy, both cookies cleared, replay of the old cookie fails, idempotent, needs CSRF).
- `server/test/change-password.test.js` (existing): the other sessions of the account die on a password change.

## Revisit when

Admin idle timeout is added, `SESSION_SECRET` rotation is needed, a second Redis-independent login path is considered, or staff stop sharing computers and a longer lifetime is wanted.
