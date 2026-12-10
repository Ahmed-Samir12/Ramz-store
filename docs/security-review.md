# Security review (T8.1): OWASP ASVS 5.0, Level 2

- **Date:** 2026-12-09, branch `feat/m8-release`. **Who:** the developer with Claude (AI assistant), reading the code
  and writing tests. **This is a self-review, not a penetration test.** An outside test before or soon after launch is
  still recommended (go-live checklist).
- **Status words:** **pass** (already true, evidence given), **fixed** (changed in this PR, with a test), **accepted**
  (a known gap, with an owner and a reason), **open** (must be done before launch), **n/a** (the feature does not
  exist).
- Earlier reviews this builds on: findings H1 to H8 and S1 to S6 (ADR-042), [security.md](security.md), and the M8
  plan's findings F1 to F13 ([m8-release-plan.md](plans/m8-release-plan.md)).

## Summary

| Area                         | Result                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| Release blocker H5 (pay CSP) | **fixed**: the card form is bundled and served from our origin; checked in a real browser (below)  |
| Access control (IDOR)        | **pass + new net**: route-inventory test covers all 68 routes; found one fragile design, **fixed** |
| Sessions                     | **fixed**: admin 2-hour idle timeout; secret rotation without logging everyone out                 |
| Passwords                    | **fixed**: temporary passwords expire after 72 hours                                               |
| Configuration                | **fixed**: production refuses `TRUST_PROXY=0` and a Redis URL without a password                   |
| Logging                      | **fixed**: four password field names were missing from the redaction list                          |
| Still open before launch     | the payment sandbox checklist (T3.7, below), an outside test (recommended), the PDPL items (T8.4)  |

## Chapter by chapter

### V1 Encoding and sanitization — pass

- Output: React escapes text; ESLint bans `dangerouslySetInnerHTML` (`react/no-danger` in `client/eslint.config.js`). No server-side HTML except
  emails, which escape every value (`server/test/email.templates.test.js`).
- SQL: Prisma queries and tagged `$queryRaw` / `sqltag` only; no string-built SQL (grep for `$queryRawUnsafe` and
  `$executeRawUnsafe` in `server/src`: only Prisma's own generated client, none in our code).
- CSV export (ADR-047): formula injection guarded with a leading `'`.

### V2 Validation and business logic — pass, with numbers

- Every body, query and parameter goes through a strict Zod schema (`validate()`); unknown keys are a 400.
- **Booking spam:** 20 bookings per IP per hour, per-phone limits and the collision rules
  (`test/integration/booking.abuse.int.test.js`, `booking.collision.int.test.js`).
- **Ticket-code guessing:** codes are 8 characters from a 32-symbol alphabet, 32^8 ≈ 1.1 × 10^12. `/track` needs the
  code **and** the phone number, and allows 10 failures per IP and 10 per code in 15 minutes
  (`tracking.policy.js`). Even an attacker who knows a phone number and has 100 IP addresses gets about 96,000 guesses a
  day; with 1,000 live codes the chance of one hit per day is below 1 in 10,000,000.
- **Enumeration through `/track`:** a wrong phone and an unknown code give the same 404 and body
  (`tracking.routes.test.js`). Timing: both paths run the same database lookup by code; **not measured** under load
  (accepted: the lookup is an indexed point read, any difference is far below network noise; revisit if the lookup
  changes).
- Money logic: see "Money threat model" below.

### V3 Web frontend security — fixed

- **CSP:** strict everywhere: `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`,
  `frame-ancestors 'none'`, `base-uri 'self'`, no `unsafe-inline` or `unsafe-eval`.
- **Pay page (H5, release blocker), fixed (ADR-052):** before this PR the page loaded the Moyasar form from
  `cdn.jsdelivr.net` without Subresource Integrity, and the CSP did not even allow that host, so the form could not
  load in production. Now the form is the pinned npm package, bundled by Vite into its own chunk and served from our
  origin. The pay-page CSP only adds `connect-src` and `form-action` for `https://api.moyasar.com`.
  **Evidence (real browser, production build, 2026-12-09):** `/pay/RZ-UNZ4C36A` shows the card form (mada, Visa,
  Mastercard logos, test-mode banner); console empty, **0 CSP violations**; every resource from `localhost:3000`
  (`assets/moyasar.umd-*.js`, `assets/moyasar-*.css`); response header
  `script-src 'self';style-src 'self';...;connect-src 'self' https://api.moyasar.com;...;form-action 'self' https://api.moyasar.com`.
  **NOT verified:** paying with a sandbox card and the 3-D Secure redirect (T3.7 checklist; those use
  `api.moyasar.com`, which the policy allowed before and still allows).
- The package contains a telemetry call to `appsignal-endpoint.net`; our CSP blocks it (no customer data leaves
  through it). Apple Pay, Google Pay and Samsung Pay scripts are in the package but not enabled (`methods:
['creditcard']`).
- Cookies: `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Strict` in production (`config.test.js`).
- HSTS one year with subdomains; `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy` denies
  camera, microphone, geolocation.

### V4 API and web service — pass

- JSON only, 20 kB body limit (64 kB for the webhook), CSRF token in a header on every write (`csrf.test.js`).
- One error shape; 5xx never shows internal detail (`app.test.js`, error handler).

### V5 File handling — n/a

No uploads exist. If added: type and size checks, private storage, scanning (security.md).

### V6 Authentication — fixed

- argon2id (exact version `0.45.2` now, finding F2; its install script is blocked and the prebuilt binary is used,
  `allowScripts` records that on purpose: `argon2@0.45.2: false`), dummy hash for unknown accounts so every failure
  takes the same time, throttling per account and per IP (`login-throttle.test.js`).
- **Temporary password expiry, fixed:** a temporary password (new account or admin reset) works for **72 hours**,
  counted from the last reset. After that it is refused with `TEMPORARY_PASSWORD_EXPIRED`, only when the password
  itself was right, so it tells a guesser nothing (`staff-auth.test.js`, "temporary password expiry"). The login page
  says so in Arabic and tells the employee to ask the admin.
- Forced change on first login (`requirePasswordChanged`, `change-password.test.js`).
- No MFA. **Accepted** for launch (owner): staff are few, argon2 plus throttling plus idle timeout; revisit when there
  are more than about 10 admins or after any account incident.

### V7 Session management — fixed

- Server-side sessions in Redis, new id at login, 8-hour absolute lifetime checked on the server
  (`staff-auth.test.js`).
- **Admin idle timeout, fixed:** an admin session ends after **2 hours without activity** (the plan proposed 30 minutes; the owner chose 2 hours on 2026-12-09: admins check the dashboard a few times a day, and the admin PC should lock itself; on a shared or counter PC, shorten it in `staff-session.js`). Background refreshes
  (dashboards, heartbeats) send `X-Ramz-Background: 1` and do not count; the first load of a page does. Employees keep
  the 8-hour session (their screen is open all shift). Tests: `staff-auth.test.js` "admin idle timeout",
  `client/src/api/http.test.js`.
- **Secret rotation, fixed (ADR-051):** `SESSION_SECRET_PREVIOUS` and `CSRF_SECRET_PREVIOUS` keep existing sessions
  and tokens valid while the new secret signs everything new (`config.test.js`, "previous secrets"). Steps in the
  runbook, "Rotating secrets".
- Password change or reset ends every older session (`passwordChangedAt`).

### V8 Authorization — pass, one fragile design fixed

- **Route inventory test (new):** `server/test/route-inventory.test.js` lists all 68 routes with an access class
  (public, webhook, session, staff, ready, booked, employee, admin). It fails if a route is added without an entry, and
  it calls every route: staff, employee and admin routes answer 401 without a login; every admin route answers 403 to
  an employee; every employee route answers 403 to an admin; the payment routes answer 404 to a browser that did not
  make the booking.
- **Mutation check (proof that the test catches mistakes):** removing the guards from a router made the test fail.
- **Finding, fixed:** the admin routes were protected because the **employees router is mounted first** and its
  `router.use(guards)` runs for every `/api/v1/admin/...` request, whatever router answers it. Removing the refunds
  router's own guard left refunds protected only by that accident of mount order. Now `app.js` has **one explicit gate**
  for `/api/v1/admin` (staff, password changed, admin), and each router keeps its own guards as a second layer.
  `requireStaff` loads the staff member once per request, so the layers add no query.
- **Same pattern, accepted:** the presence router at `/api/v1/staff` guards every `/api/v1/staff/...` path that reaches
  it (employee only), including `/staff/tickets` and `/staff/statistics`, which also guard themselves. This fails safe
  (more protection, never less); a future admin route placed under `/api/v1/staff` would be refused and noticed at once.
- Ownership in SQL: employees see only their own tickets (another employee's code is the same 404 as an unknown code),
  admins see customer contact only for completed tickets, and each view is audited (ADR-036, ADR-039).
- **H6 accepted:** paying is only possible in the browser that made the booking. The pay page now says so plainly in
  Arabic instead of a bare "not found".

### V9 Self-contained tokens — n/a

No JWTs. The email-change token is random, stored as a hash, single use (ADR-047).

### V10 OAuth and OIDC — n/a

### V11 Cryptography — pass

- argon2id for passwords; HMAC-SHA256 for CSRF tokens and throttle keys; `timingSafeEqual` for the webhook token.
- Random values from `crypto.randomBytes` / `randomUUID`. No home-made crypto.

### V12 Secure communication — pass (design), open (real certificate)

- Nginx: TLS 1.2 and 1.3 only, session tickets off, HTTP redirected, HSTS (ADR-048). The smoke test checks HSTS and a
  certificate valid for 14 more days. **Open:** the real certificate on the real VPS (go-live checklist).
- Postgres and Redis are on an internal Docker network with no published port (boot test).

### V13 Configuration — fixed

- Production refuses: an http `BASE_URL`, placeholder secrets (`change-me`, `REPLACE`), **`TRUST_PROXY=0`** (it was
  only a warning; with 0 the Secure cookie is never set and all visitors share one rate-limit bucket), **a Redis URL
  without a password**, SMTP sending, live Moyasar keys without `MOYASAR_ALLOW_LIVE` (`config.test.js`; that last rule had no test before this review, now
  it has one).
- Container: non-root, read-only file system, no npm, all capabilities dropped (ADR-049, boot test).
- Database: the app role cannot change the schema (boot test proves CREATE, DROP, TRUNCATE, ALTER are refused).
- Dependencies: exact versions, `npm audit --omit=dev` 0, image scan with no fixable HIGH/CRITICAL, SBOMs, Dependabot
  for npm, Docker and Actions.

### V14 Data protection — pass, PDPL items open (T8.4)

- `Cache-Control: no-store` on every API answer and, **fixed**, on `/livez` and `/healthz` too.
- Retention jobs for emails, webhooks, old tickets (ADR-042). **Open (T8.4):** monthly package agreements, backups.

### V15 Secure coding and architecture — pass

- Module boundaries enforced by ESLint and a test; one place for each guard; typecheck in CI.
- **Finding (outside M8):** ESLint 9 is out of support (npm prints a deprecation). Dev tool only; upgrade to the
  next major in its own PR.

### V16 Security logging and error handling — fixed

- One JSON log line per request, no query strings, no bodies; redaction list for personal data and secrets.
- **Fixed:** `currentPassword`, `newPassword`, `temporaryPassword` and `passwordHash` were not in the redaction list
  (they never reach a log line today, but nothing stopped a future `logger.info(body)`). Test: `logger.test.js`.
- `/healthz` now logs which dependency failed (`readiness check failed`); the public answer stays up/down only.
- `/healthz` sits before the session and the global limit; **fixed:** it now has its own limit (120 a minute per IP,
  in memory so it still works when Redis is down).
- **Plan deviation:** the plan said "`/healthz` status only". It still returns `database: up|down` and
  `redis: up|down`, because the deploy script and the monitors (T8.3) need to know which one is down, and two words
  reveal nothing an attacker can use. No error text is returned.

### V17 WebRTC — n/a

## Money threat model

| Threat                              | Defence                                                                                                        | Proof                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Forged webhook                      | Constant-time token check, then the payment is **fetched again from Moyasar**; the webhook body is not trusted | `payments.webhook.test.js`, `payments.int.test.js`          |
| Replayed webhook                    | Deduplication table, conditional status updates, re-fetch                                                      | `payments.int.test.js`                                      |
| Amount or currency tampering        | The payment intent fixes amount and currency on the server (ADR-030); the result is checked against the ticket | `payments.gateway.test.js`                                  |
| Forged return page (`?status=paid`) | `status` and `message` in the URL are ignored; the server asks Moyasar                                         | `PayReturn.jsx`, `payments.int.test.js`                     |
| Paying for someone else's booking   | Payment routes accept only codes booked in this browser session (H6)                                           | `route-inventory.test.js`                                   |
| Double refund                       | Lease, fencing on the claimed attempt, fetch before each refund; Moyasar refuses a second full refund          | `refunds.int.test.js`; a few-ms window **accepted**         |
| Insider refund abuse                | Admin only, CSRF, per-admin limit, audit row in the same transaction; the action only queues                   | `refunds.admin.int.test.js`                                 |
| Payment after the ticket expired    | Expiry job and payment both take the ticket lock; a late payment is refunded                                   | `booking.expiry.gateway.int.test.js`, `timeout.int.test.js` |
| Live keys by mistake                | Production refuses live keys unless `MOYASAR_ALLOW_LIVE=true`, which is set only after T3.7                    | `config.test.js`                                            |

## Payment launch gate (T3.7): sandbox checklist

Run on **staging** with the Moyasar **test** keys, in a real browser, and fill the last two columns. `MOYASAR_ALLOW_LIVE`
stays unset until every row passes. Test card numbers: Moyasar's documentation ("Testing cards").

| #   | Case                                          | Expected result                                                                        | Actual | Date |
| --- | --------------------------------------------- | -------------------------------------------------------------------------------------- | ------ | ---- |
| 1   | Page loads                                    | Form shows, browser console has no CSP error                                           |        |      |
| 2   | mada card, success                            | Return page "paid"; ticket PAID then assigned; one payment row; confirmation email row |        |      |
| 3   | Visa, 3-D Secure success                      | Redirect to the bank page and back; as row 2                                           |        |      |
| 4   | Mastercard, 3-D Secure failure                | Return page "failed"; ticket still PENDING_PAYMENT; customer can try again             |        |      |
| 5   | Customer closes the tab after paying          | Webhook marks it paid within a minute; tracking shows paid                             |        |      |
| 6   | Webhook blocked (`deny` in Nginx for a while) | Return page still settles it (server asks Moyasar); reconciliation catches any left    |        |      |
| 7   | Pays after the 30-minute deadline             | Ticket stays expired, refund created and sent; refund email                            |        |      |
| 8   | Same booking paid twice (two tabs)            | Second payment refunded automatically                                                  |        |      |
| 9   | Admin "queue refund" on a paid ticket         | Refund row, Moyasar shows the refund, audit row                                        |        |      |
| 10  | Logs after all of the above                   | No card number, no phone, no email, no `client_secret` in any log line                 |        |      |
