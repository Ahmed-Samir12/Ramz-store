# Security baseline

Decision record: [ADR-013](adr/0013-security-baseline-and-no-credentials-rule.md). Items marked **done** exist and are tested in M0.

## Implemented in M0

- **done** Configuration validated at startup; the process refuses to start on a missing or invalid variable; error messages never print values. Production rejects http URLs, placeholder secrets and identical session/CSRF secrets.
- **done** Helmet with a strict Content Security Policy (own origin only, no `unsafe-inline`, no `unsafe-eval`, no nonce needed because the Vite build has no inline scripts), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, `X-Powered-By` removed.
- **done** Cookie sessions in Redis: `HttpOnly`, `SameSite`, `Secure` and `__Host-` prefix in production.
- **done** CSRF protection on every state-changing request, bound to the session; webhook paths are the only exemption.
- **done** Global rate limit in Redis; a factory for stricter per-route limits (login, booking, AI) in later milestones. Keyed on the staff id for a logged-in session, otherwise on the IP (review S1, ADR-042).
- **done** Password hashing is bounded (review S2, ADR-042): at most 2 argon2 hashes at once and 20 waiting; beyond that 503 `SERVER_BUSY`, never "wrong password". Keeps the libuv pool free for DNS (payments, emails).
- **done** Small request body limits (20 KB) and typed validation with Zod; validation errors never echo submitted values.
- **done** One error handler: stack traces and internal messages go to logs, never to clients. Every response carries a request id.
- **done** Logs redact cookies, authorization headers, phone numbers, emails, ID numbers, tokens and secrets. Query strings are not logged.
- **done** Customer emails (T5.4, ADR-040): rendered only from the outbox row, every typed value validated, stripped of control and bidi characters and HTML-escaped; the subject is fixed text plus a pattern-checked code (no header injection); the recipient is re-validated before sending; logs carry ids and codes only (`toEmail`, `templateData`, `apiKey` redacted). The provider key lives only in `RESEND_API_KEY` (sending access only).
- **removed** Resend webhook and suppression list (ADR-044, 2026-12-08): one less public endpoint and secret. Bounces and complaints are watched in the Resend dashboard. The admin list of suppressed addresses and its audited reveal are gone with it.
- **done** Development emails (ADR-044): SMTP to a Mailtrap sandbox only; `SMTP_HOST` is refused in production, STARTTLS is required for any non-local SMTP host (no password in clear), SMTP error text is never stored or logged.
- **done** Booking email (T5.6): RFC-reasonable validation with length limits, lower-cased; the booking answers the same for every address (no enumeration).
- **done** React escapes output by default; ESLint forbids `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `localStorage` and `sessionStorage` in the client (shared office computers).
- **done** The client gets its CSRF token from `GET /api/csrf`, keeps it in memory and sends it in `X-CSRF-Token`; one automatic retry on `CSRF_INVALID`.
- **done** The API answers only JSON; unknown `/api` paths and missing files never return the HTML page.
- **done** Database statement and idle-transaction timeouts; transactions roll back on any error and have explicit time limits.
- **done** Prisma errors are logged by type, code, model and field only, because their messages can contain submitted data. Raw SQL is allowed only through the tagged-template API (parameterized); the `Unsafe` variants are forbidden.
- **done** Dependabot, `npm audit` (high severity fails the build), exact dependency versions, lock file committed.

## Required in later milestones

- Staff login: argon2id, throttling, session regeneration after login, CSRF token re-issue (T1.4).
- ~~Ownership and branch checks in services, with tests that try to read other users' tickets (T1.5, T2.7, T4.6).~~ **done** for T4.6 (ADR-036): every employee ticket query filters on the logged-in employee, another employee gets the same 404 as for an unknown code, the customer phone is selected only for a completed ticket and each view is audited (`ticket.contact_viewed`), the email is never sent to an employee.
- Payment webhook: constant-time `secret_token` check, re-fetch from the Moyasar API, amount and currency check, deduplication (T3.3).
- File uploads, if any: type and size validation, private storage, malware scanning.
- Audit log of staff views of client data (M7/M8).
- Backups with a tested restore, alerts (M8). ~~PDPL retention and deletion~~ **done** for the database (review S3, ADR-042): emails 30 days, webhook rows 90 days, closed tickets anonymized after 24 months; audit log and suppression list kept. Agreements (24 months after they end) **done** in T8.4 (ADR-055); backups are kept 93 days (ADR-053). No privacy notice on the site (owner's decision, accepted risk).

- **done** Refund worker finish fenced on the claimed attempt, and the lease re-checked right before each refund request (review S6, ADR-042). Moyasar has no refund idempotency key, so a few milliseconds of double-refund risk remain; Moyasar refuses a second full refund.

- **done** Admin refund actions (T4.10, ADR-035): admin only, CSRF, per-admin rate limit, audit row in the same transaction, no customer data in the list, and no call to Moyasar from the action (the refund worker always fetches first).

- **done** Admin ticket reassignment (T4.8, ADR-037): admin only, CSRF, per-admin rate limit, strict body (no status, no deadline, no branch), one transaction in the global lock order, optimistic owner check, audit row and event in the same transaction, no customer data in the list or the event, one answer for every ineligible target.

- **done** Mark as notified (T5.2, ADR-039): employee route filtered on the owner in SQL, admin route audited, CSRF, per-staff limits, idempotent, event without customer data. Admins may view the phone of a COMPLETED ticket only, and each view writes `ticket.contact_viewed`.

- **done** Chat assistant (M6, ADR-043): rule-based, no language model and no outside call, so no customer text leaves
  the server and nothing is stored. `POST /api/v1/chat` has a strict body (a role, a system text or a history is a
  400), CSRF, a per-IP limit (60 per 10 minutes) and a 500-character cap. It reads only the public catalog (active rows,
  explicit selects); there is no code path to tickets, payments or people. Answers are plain text; the widget renders
  text only and links only to `/s/<slug>` from the validated list. One metadata-only log line per answer (a test
  proves the message never reaches the logs). Messages that look like they hold a phone, ID, card, IBAN or email, and
  questions about passwords or codes, get a warning.

- **done** Statistics (M7, [plan](plans/m7-statistics-plan.md)): GET only, role guards on every route (401/403
  tested), per-staff limits, strict queries (an `employeeId` or any unknown key is a 400). Employee statistics take the
  id from the session only and filter on it in SQL (a two-employee test). No customer column is selected; a test
  checks that the seeded customer name, phone and email never appear in any answer, and the employee table has no
  email. Parameterized SQL only (`$queryRaw` and `sqltag` fragments).

- **done** Personal account `/me` (T7.5, ADR-046): strict body (role, branch, active, capacity and password keys are
  a 400), field-by-field update (no mass assignment), explicit selects (no hash in any answer), email change only with
  the current password, password change only through the existing `change-password` (session regenerated, other
  sessions revoked), CSRF, per-staff limits, audit rows without values. Open: a changed email is not verified.

## Threat list (short)

| Threat                                      | Main defence                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Government credentials collected by mistake | Rule: no such fields; warning text; length caps on free text                                   |
| Reading another client's ticket (IDOR)      | Random codes, code plus phone, rate limits, ownership checks in services, route-inventory test |
| Forged or replayed payment webhook          | Token check, re-fetch from Moyasar, amount match, deduplication                                |
| Prompt injection through chat               | No model: the question is matched, never followed (ADR-043); read-only                         |
| Insider abuse                               | Roles, least privilege, audit log                                                              |
| XSS                                         | "React escaping, ESLint bans on raw HTML, strict CSP".                                         |
| CSRF                                        | Session-bound tokens on all state-changing requests                                            |
| Account takeover                            | argon2id, throttling, rotating sessions, 72 h temporary passwords, admin idle 2 h              |
| PII in logs                                 | Redaction list, no query strings, no bodies                                                    |

## Known advisories

- **2026-12-09, dev tools only:** ESLint 9 is out of support (npm prints a deprecation notice). It never runs in
  production. Upgrade to the next major in its own pull request (finding in the M8 plan).

- **2026-10-30, moderate, dev tools only:** `minimatch` denial of service through glob patterns (GHSA-g3hv-75wg-m249), pulled in by ESLint and nodemon. Production dependencies have no known vulnerabilities (`npm audit --omit=dev`). The suggested `npm audit fix --force` would install a very old ESLint, so it is **not** applied. CI fails only on high severity. Re-check when ESLint or nodemon release a fix; Dependabot opens the pull requests.

- **done** (ADR-047) Email change confirmed by a link: current password first, then a 256-bit token sent only to the new address, stored as its SHA-256, single use, 24 h, valid only from the same account's session (CSRF), constant-time compare, one answer for every failure; the token travels in the URL fragment (never sent to a server, not in logs or Referer) and the page removes it from history; the outbox blanks the token once the email is sent or failed; the old address gets a notice with the new one masked; an admin email change clears a pending one.
- **done** (ADR-047) CSV export of the employee table: built in the browser from data the page already shows (no customer fields); text cells starting with `= + - @`, tab or CR get a leading `'` (formula injection).
- **done** (T8.1) The admin employee routes have their own limit: 30 writes per admin in 15 minutes.

## T8.1 security review (2026-12-09)

Full review against OWASP ASVS 5.0 Level 2: [security-review.md](security-review.md). Fixed in that work: the payment
form is bundled and served from our origin (ADR-052, release blocker H5); one explicit guard for every
`/api/v1/admin` path (it used to depend on router mount order); a route-inventory test covering all 68 routes;
temporary passwords expire after 72 hours; admin sessions end after 2 idle hours (background polling does not
count); session and CSRF secrets can be rotated without logging everyone out (ADR-051); production refuses
`TRUST_PROXY=0` and a Redis URL without a password; four password field names added to log redaction; `/healthz`
not cached and rate limited. Still open before launch: the payment sandbox checklist (T3.7), an outside penetration
test (recommended), PDPL items (T8.4).

## T8.2 backups (2026-12-09, ADR-053)

- Backups are encrypted with `age` while `pg_dump` streams: no plain dump is ever written to disk, and the bucket holds
  only ciphertext (checked in the boot test). The decryption key is never stored on the server.
- `pg_dump` runs as `ramz_backup` (read-only, `pg_read_all_data`); restores run as the superuser in a separate,
  short-lived container with the key on standard input (RAM disk only).
- A live restore refuses a database that has tables; it cannot overwrite production by mistake.
- The reconciliation after a restore is read-only (Moyasar list API with the secret key, no writes) and prints no
  customer data: booking code, amounts, statuses and Moyasar ids only.
- Open: with a bucket key that may delete, root on the VPS can also delete the off-site copies. Use a write-only key
  plus bucket lifecycle rules (`BACKUP_PRUNE=0`) when the provider is chosen.

## T8.3 monitoring (2026-12-09, ADR-054)

- Alert messages carry counts, rule names and times only; heartbeats store an error code, never an error message.
- The Telegram bot token is in the request URL: errors from the channel carry a status code only (tested), never the
  URL or the response body.
- `ramz.sh sql` runs as the read-only backup role (checked in the boot test: a DELETE fails).
- The app mounts the backups volume read-only for the backup age and disk checks; the dumps in it are `0600` age
  ciphertext owned by the backup user, so the app cannot read them.
- The certificate check connects to Nginx without verifying the chain on purpose: it reads only the expiry date and
  sends nothing.

## T8.4 privacy (2026-12-09, ADR-055)

- No web endpoint can export or erase customer data: only an admin on the server, through `ramz.sh customer-data`,
  after the ticket code AND the phone match. Every run is audited; the phone is asked, never an argument.
- Erase locks the customer's rows and decides on the locked rows (no payment can land in between); it refuses open
  tickets, moving money and running agreements.
- Erased data stays in encrypted backups up to 93 days; the runbook says to repeat erases after a restore.

## T8.5 end-to-end, load and resilience (2026-12-10, ADR-056)

- New setting `MOYASAR_API_BASE` (load test only). Missing = the real Moyasar API. Any other value must be a `.test`
  host (reserved, never on the internet), and the app refuses to start with it and an `sk_live_` key. Tests in
  `config.test.js`.
- The e2e fixtures empty a database: they refuse any database whose name does not end in `_e2e` or `_test`, and any
  Moyasar key that is not `sk_test_` (`e2e-fixtures.guard.test.js`). The random admin and employee password is written
  to `e2e/.state.json` (git-ignored) and the file is deleted after the run.
- Load and drills run only on a private Docker network with throw-away secrets (`openssl rand`), never against
  Moyasar, Resend, staging or production.

- **Image scan 2026-12-10 (T8.5):** `docker build --target runtime` then `deploy/ci/scan.sh` (Trivy 0.70.0, pinned):
  passed. npm packages in the image: 0 HIGH/CRITICAL. Secrets in layers: none. `npm audit --omit=dev`: 0. Debian 12.15
  base: 9 HIGH/CRITICAL **with no fix published** (accepted for release, the scan gate only fails on fixable ones; look
  again at every release and when Debian ships fixes): zlib1g CVE-2023-45853 (CRITICAL, will not fix: minizip, not
  used by Node), gzip CVE-2026-41992, libacl1 CVE-2026-54369, libsystemd0 and libudev1 CVE-2026-16742, libtinfo6, ncurses-base
  and ncurses-bin CVE-2025-69720, perl-base CVE-2026-9538 (8 HIGH, 1 CRITICAL).
  None of these tools is called by the app at run time; the container runs read-only as a non-root user (ADR-049).
  First try failed with a Docker socket timeout right after the build (Docker Desktop busy); the retry passed.

## T8.8 customer reviews (2026-12-10, ADR-058)

- New public write `POST /api/v1/reviews`: CSRF, strict body, honeypot, 10 per IP per hour, and ownership proven by
  ticket code + phone with the SAME per-code throttle as `/track` (guesses on both pages share one counter). Same 404
  for a wrong phone and an unknown code. Only COMPLETED tickets; one review per ticket (unique index).
- New public read `GET /api/v1/reviews`: approved reviews only; fields listed by hand (name the customer typed, rating,
  text, service name, date). Integration test checks no phone, customer name or ticket code is in the answer.
- Admin approve/hide: behind the admin gate, per-admin rate limit, conditional update, audit rows `review.approved`
  and `review.hidden`. In `test/route-inventory.test.js`.
- Stored XSS: reviews are rendered by React as text (no `dangerouslySetInnerHTML`); links are refused at input.
- Privacy: export includes the review, erase deletes it. Approved reviews survive the automatic ticket anonymisation
  (published with consent under a chosen name).
- Invented sample reviews exist only for `npm run dev` and are absent from the production build (grep of
  `client/dist`).

## Refund closed by hand (2026-12-10, ADR-059)

- New admin write `POST /api/v1/admin/refunds/:refundId/close`: behind the admin gate, CSRF, the refund actions'
  per-admin rate limit, strict body (a 10-500 character note, no control characters). In the route inventory.
- Only FAILED refunds; conditional update under the worker's lock order, so it cannot race a retry or the worker.
- Never calls Moyasar, never sends an email. Recorded three times: the refund row (who, when, note), the ticket event
  (`byHand: true`) and the audit log. A database CHECK refuses a MANUAL row without who, when and note.
- Risk accepted: the system cannot verify that money really went back; it records whose statement it is.

## Customer service requests (2026-12-18, ADR-066)

- New public write `POST /api/v1/service-requests`: CSRF, global limit, 5 per IP per hour (every attempt counts),
  `Idempotency-Key` UUID header (replay or 409 on a changed body), strict body (a status, source, price, service id,
  admin id, email, branch or file field is refused), honeypot, server-side Saudi mobile normalization, at most 3 open
  requests per phone in 24 h, open-duplicate check. Category named by its public slug and checked
  active; one answer for every bad category. Answer: an opaque `SR-` reference (CSPRNG, 31^8), never the id.
- No ticket, payment or payment intent is created. No upload of any kind. No customer field is logged.
- Admin routes behind `requireStaff → requirePasswordChanged → requireAdmin` (and the `/admin` gate), CSRF,
  per-admin read and write limits. The list has no name, phone or description; every detail view writes
  `service_request.contact_viewed`. All seven routes are in `test/route-inventory.test.js`.
- Create-service-from-request: one transaction (row lock, the catalog's own validation and insert, conditional link,
  audit rows), so no orphan service and no double conversion; `UNIQUE(created_service_id)` and CHECK constraints
  back it in the database. Proven with 5 rounds of 3 concurrent admins.
- WhatsApp link built on the server by the existing helper: number rebuilt from digits, text percent-encoded and
  cleaned of control/bidi characters, service link = `BASE_URL` + a slug matching the catalog pattern; the client
  opens only `https://wa.me/` links. Never sent automatically; the "sent" confirmation is a separate, audited,
  idempotent action.
- Stored XSS: every customer text is rendered by React as text.
- Privacy: covered by the 24-month retention job and the customer-data export/erase script (ADR-055).
- Required documents (ADR-067, 2026-12-20; removed for two days by ADR-066): public text an admin writes, at most 15
  items of 120 characters, rendered as text. Items that ask for a password, a code or an Absher/Nafath/Qiwa login are
  refused by the server with the booking form's check (ADR-013). Nothing is uploaded or stored about the customer.
