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
- **done** Resend webhook (T5.5, ADR-041): Svix HMAC signature over the raw body, verified with `node:crypto` and a constant-time compare, 5-minute timestamp window, `svix-id` dedupe in the same transaction, 401 without a configured secret. The suppressed address comes from our outbox row, never from the payload. Admins see suppressed addresses masked; the full address only for a suppressed ticket, audited (`ticket.email_viewed`).
- **done** Booking email (T5.6): RFC-reasonable validation with length limits, lower-cased; no enumeration (booking never reads the suppression list and answers the same for every address; a test pins the readers of that table).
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
- Backups with a tested restore, alerts (M8). ~~PDPL retention and deletion~~ **done** for the database (review S3, ADR-042): emails 30 days, webhook rows 90 days, closed tickets anonymized after 24 months; audit log and suppression list kept. Still open: monthly package agreements (no rule yet) and backup retention (must match).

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

## Threat list (short)

| Threat                                      | Main defence                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| Government credentials collected by mistake | Rule: no such fields; warning text; length caps on free text             |
| Reading another client's ticket (IDOR)      | Random codes, code plus phone, rate limits, ownership checks in services |
| Forged or replayed payment webhook          | Token check, re-fetch from Moyasar, amount match, deduplication          |
| Prompt injection through chat               | No model: the question is matched, never followed (ADR-043); read-only   |
| Insider abuse                               | Roles, least privilege, audit log                                        |
| XSS                                         | "React escaping, ESLint bans on raw HTML, strict CSP".                   |
| CSRF                                        | Session-bound tokens on all state-changing requests                      |
| Account takeover                            | argon2id, throttling, rotating sessions                                  |
| PII in logs                                 | Redaction list, no query strings, no bodies                              |

## Known advisories

- **2026-10-30, moderate, dev tools only:** `minimatch` denial of service through glob patterns (GHSA-g3hv-75wg-m249), pulled in by ESLint and nodemon. Production dependencies have no known vulnerabilities (`npm audit --omit=dev`). The suggested `npm audit fix --force` would install a very old ESLint, so it is **not** applied. CI fails only on high severity. Re-check when ESLint or nodemon release a fix; Dependabot opens the pull requests.
