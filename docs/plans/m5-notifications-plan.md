# Plan: M5 Notifications (T5.1 to T5.6)

Written 2026-12-07 on branch `feat/m5-notifications` (cut from `origin/main` at `7f0c458`, which holds the finished
M4; the local `main` was behind). **Status: approved 2026-12-07 (decisions in section 8).**

Read before writing: `docs/README.md`, `tasks.md`, `requirements.md`, `security.md`, `runbook.md`, `code-tour.md`,
`history.md`, the ADR index and ADR-005, 008, 012, 013, 014, 025, 029, 033, 034, 036; `schema.prisma` and all six
migrations; the three outbox writers (`payments.repository.js` `queueBookingConfirmation`, `timeout.repository.js`
`queueTimedOutEmail`, `refunds.repository.js` `queueRefundedEmail`); `tickets.repository.js`, `tickets.guard.test.js`,
`ticket-state.test.js`; `modules/staff-tickets/*`, `modules/refunds/*` (worker, claim, policy), `admin-tickets.*`,
`booking.schemas.js`; `jobs/runner.js`, `server.js`, `app.js`, `env.js`, `config.js`, `shared/logger.js`,
`shared/phone.js`, `shared/whatsapp.js`, `shared/middleware/csrf.js`; `test/helpers/*`, `refunds.int.test.js`,
`staff-tickets.int.test.js`; `client/src/pages/staff/*`, the admin page list, `lib/staffTicket.js`; CI workflow,
`docker-compose.yml`, `server/.env.example`.

## 0. Baseline (before any change)

| What                                | Result                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| `npm ci`                            | OK (warning: `argon2` install script not in `allowScripts`; prebuilt binary is used) |
| Server tests, real Postgres + Redis | **63 files, 875 tests, all passed** (452 s), Postgres 17 + Redis 7 in Docker         |
| Client tests + build                | **31 files, 229 tests, all passed**; Vite build OK (6.7 s)                           |
| Lint, Prettier                      | clean; the whole root `npm run check` exited 0                                       |

## 1. Current state, checked against the code (not against `tasks.md`)

| Task | `tasks.md` says    | The code says                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T5.1 | done               | **Mostly done.** `shared/whatsapp.js` builds the link only from an already-normalized `9665xxxxxxxx`; normalization lives in `shared/phone.js` and runs at booking. The message carries **name, service, code, branch** (ADR-036), while the M5 brief says **code and branch only** (open question Q1). No control-character stripping in the message parts.                                                              |
| T5.2 | open (button done) | Button done (`StaffTicket.jsx`, `whatsappUrl`). **No "mark as notified"**: no repository function, route, or client action. `notified_at`, `notified_by_id` and the CHECK `tickets_notified_pair` exist since the first migration. The staff router is employee-only (admins get 403), so an admin path needs its own route.                                                                                              |
| T5.3 | open               | **Missing.** The dashboard shows completed tickets for 24 h only (`COMPLETED_VISIBLE_HOURS`), so an un-notified ticket silently drops off after a day. No admin report.                                                                                                                                                                                                                                                   |
| T5.4 | open               | **Rows are queued, nothing sends them.** Three writers insert into `email_outbox` in the same transaction as the state change, with `ON CONFLICT (ticket_id, kind) DO NOTHING`. `template_data` = `{customerName, publicCode, serviceName, branchName, amountHalalas}` for all three kinds. No worker, no adapter, no templates. `email_outbox` has **no CHECK constraints** and no column for the provider's message id. |
| T5.5 | open               | **Missing.** No Resend code, no env vars, no webhook, no suppression data.                                                                                                                                                                                                                                                                                                                                                |
| T5.6 | open               | **Validation done**: `booking.schemas.js` requires `email`, trims, `max(254)`, `z.email()`, lowercases; the booking answer does not echo it; `/track` never takes or returns it. **Missing**: the "bounced" flag (needs T5.5 data).                                                                                                                                                                                       |

### What the outbox rows look like today (the worker must accept exactly this)

- `kind` in `BOOKING_CONFIRMED` (written by `settle()` when a payment is accepted), `TICKET_TIMED_OUT` (sweeper),
  `TICKET_REFUNDED` (refund worker, only when the ticket itself moved to `REFUNDED`).
- `to_email` = `tickets.customer_email` (lowercased at booking). `ticket_id` always set by these writers (nullable in
  the schema).
- `template_data` JSON with five keys; `amountHalalas` is the ticket price (timeout, booking) or the refunded amount
  (refund). Values were typed by customers (`customerName`) or admins (`serviceName`, `branchName`): **untrusted**.
- `status = PENDING`, `attempts = 0`, `next_attempt_at = now()`.

## 2. Order of work

T5.1 -> T5.2 -> T5.3 (WhatsApp track, no external dependency), then **T5.4 -> T5.5 -> T5.6** (email track).

Change from the brief (T5.6 -> T5.4 -> T5.5): the validation half of T5.6 already exists, and its remaining half (flag
bounced addresses) reads data that only T5.5 creates. Doing T5.6 first would be an empty commit or a flag with nothing
behind it. Also, the **templates move into T5.4**: the worker cannot send without rendering, and the renderer is pure
code with no provider dependency, so it belongs with the worker; T5.5 becomes "Resend adapter, webhook,
suppression, env, DNS runbook".

## 3. Per task

### T5.1 WhatsApp link builder (finish)

- **Change** `shared/whatsapp.js`:
  - `buildWhatsAppLink({ phone, message })` accepts any input form and normalizes through `shared/phone.js`
    (`normalizeSaudiMobile`), instead of only the stored form. Input longer than 32 characters is refused before any
    work. Returns `null` for anything that is not a Saudi mobile.
  - `completedMessage(...)`: strip control characters (`\p{Cc}`, bidi overrides `U+202A-202E`, `U+2066-2069`) from
    every part before clipping, so a branch or service name cannot inject line breaks or flip the text direction.
    Content per Q1.
- **Tests** (`whatsapp.test.js`, table-driven): `05xxxxxxxx`, `5xxxxxxxx`, `9665...`, `+9665...`, `009665...`, with
  spaces, dashes, Arabic-Indic and Persian digits; refuse landlines (`9661...`), short, long, 1 MB string, empty, `null`,
  numbers, `966501234567/evil`, `?x=1`, `#`, `evil.com`. Message parts with `&`, `#`, `?`, `%`, `\n`, `‮`,
  `<script>`: the link host and path never change, the `text` parameter round-trips, no control characters survive.
- **Risk**: `phone.js` accepts `9660501234567` (966 plus a leading 0) as valid. Harmless, but documented by a test.

### T5.2 Mark as notified

- **Repository** (`tickets.repository.js`, the only writer): new `markNotified(db, ticketId, actor, { employeeId })`:
  ```sql
  UPDATE tickets SET notified_at = now(), notified_by_id = ${actor.id}
  WHERE id = ${ticketId} AND status = 'COMPLETED' AND notified_at IS NULL
    [AND employee_id = ${employeeId}]           -- only for the employee path
  ```
  writes `client_notified` (actor EMPLOYEE or ADMIN, data `{}`) in the same transaction only when a row moved. It is
  **not** a status step, so it is not in `STEPS` (that table must stay transitions only; `ticket-state.test.js` walks it).
  The guard test is untouched.
- **Employee API**: `POST /api/v1/staff/tickets/:code/notified` in the existing staff router (session, password
  changed, EMPLOYEE, CSRF from `app.js`, the per-employee `ACT_LIMIT`, zod on `:code`, strict empty body). Ownership is
  in the query (`employee_id = me`): the employee who completed the ticket is its `employee_id` (reassignment only acts
  on open tickets, so it cannot change after completion).
- **Admin API**: `POST /api/v1/admin/tickets/:ticketId/notified` in `admin-tickets.routes.js` (admin guards, per-admin
  limit, `ticketIdParams`). Admin path has no owner condition. Audit row `ticket.notified_marked` in the same
  transaction.
- **Response** (both): `200 { publicCode, notifiedAt, notifiedBy: { id, name }, alreadyNotified: boolean }`.
  Idempotent: when the UPDATE moves nothing, the service re-reads; if the ticket is mine/visible, COMPLETED and already
  notified, it returns **the first notification** (`alreadyNotified: true`, same `notifiedAt`/`notifiedBy`).
  Errors: `404 NOT_FOUND` (not mine, unknown, other branch: one answer), `409 TICKET_NOT_COMPLETED` (with current
  status), `401`, `403` (admin on staff route, employee on admin route), `403 CSRF_INVALID`, `429`.
- **Concurrency**: two submits race on the row lock; the loser re-evaluates `notified_at IS NULL` after the winner
  commits (READ COMMITTED), moves 0 rows and returns the winner's result. Exactly one event.
- **Client**: on `StaffTicket.jsx`, the WhatsApp button stays a plain link; a **separate** "تم إبلاغ العميل" button
  (with a confirm step, ADR-012: trust-based) calls the endpoint, then reloads. Shows "أُبلغ في ... بواسطة ...". Admin
  button on the admin ticket view (T5.3 list).
- **Tests** (integration, real app + Postgres): authorization matrix (anonymous 401, admin on staff route 403,
  temp-password 403, other employee same branch 404, employee of another branch 404, owner 200, admin route 200,
  employee on admin route 403, no CSRF 403); wrong status for every non-COMPLETED status (409, nothing written);
  double click (second answer equals the first, one event); 20 concurrent submits x 30 loop runs (exactly one event,
  one `notified_by`, every answer has the same `notifiedAt`); CHECK pair holds. Unit: client confirm flow.
- **Risk**: the confirmation is trust-based (accepted in ADR-012). Admin "mark" records the admin, not the person who
  actually sent the message.

### T5.3 Reminders and notification-delay report

- **Employee dashboard**: `listMine` returns open tickets, **every** completed ticket with `notified_at IS NULL`
  (oldest `completed_at` first, highlighted), and notified completed tickets of the last 24 h. Response items gain
  `notifiedAt`. `LIST_LIMIT` stays 50 (the reminder group comes first so it is never cut). Updates ADR-036 item 9.
- **Admin report**: `GET /api/v1/admin/reports/notifications?days=30` (admin, rate-limited, zod `days` 1..90):
  ```json
  {
    "windowDays": 30,
    "notifiedCount": 120,
    "avgMinutes": 42.5,
    "p90Minutes": 95,
    "outstanding": {
      "count": 3,
      "oldest": [
        {
          "ticketId": 1,
          "publicCode": "RZ-...",
          "branchName": "...",
          "employeeId": 7,
          "completedAt": "...",
          "waitingMinutes": 300
        }
      ]
    }
  }
  ```
  `avg` and `percentile_cont(0.9)` over `notified_at - completed_at` for tickets completed in the window; outstanding =
  `COMPLETED AND notified_at IS NULL`, oldest 20, no customer data. Admin page section with a "mark as notified" action.
- **Index**: only if `EXPLAIN (ANALYZE, BUFFERS)` on a seeded table (about 50 k tickets) shows a sequential scan that
  matters. Candidate: `CREATE INDEX tickets_unnotified_idx ON tickets (completed_at) WHERE status = 'COMPLETED' AND
notified_at IS NULL` (tiny, only outstanding rows). EXPLAIN output goes into the PR.
- **Tests**: ordering and highlight; notified tickets leave the reminder group; report numbers on hand-made data
  (avg, p90, outstanding list) including empty window; admin-only.

### T5.4 Outbox worker and templates

Files: `modules/notifications/` with `email.policy.js` (numbers, `classify()`), `email.repository.js` (claim, mark),
`email.service.js` (one attempt, the run), `email.job.js`, `email.templates.js` (pure renderer),
`email.provider.js` (the adapter interface; the Resend implementation arrives in T5.5 in the same file, mocked in
tests).

**Migration `email_outbox_delivery`** (additive, safe with traffic):

```sql
ALTER TABLE email_outbox ADD COLUMN provider_message_id text;                 -- nullable, no rewrite
CREATE UNIQUE INDEX email_outbox_provider_message_id_key ON email_outbox (provider_message_id)
  WHERE provider_message_id IS NOT NULL;                                      -- small table: brief lock, accepted
ALTER TABLE email_outbox
  ADD CONSTRAINT email_outbox_attempts_nonnegative CHECK (attempts >= 0) NOT VALID,
  ADD CONSTRAINT email_outbox_sent_has_time CHECK (status <> 'SENT' OR sent_at IS NOT NULL) NOT VALID;
ALTER TABLE email_outbox VALIDATE CONSTRAINT email_outbox_attempts_nonnegative;  -- no write lock
ALTER TABLE email_outbox VALIDATE CONSTRAINT email_outbox_sent_has_time;
```

Rollback (documented in the migration folder as `down.sql`, run by hand): drop the two constraints, the index and the
column. Old code never reads them, so rolling the code back first is safe. No enum change (adding an enum value cannot
be used in the same transaction and is not reversible): a suppressed row ends as `FAILED` with
`last_error_code = 'SUPPRESSED'`.

**Worker** (same shape as the refund worker, ADR-034): every 30 s, at most 25 rows per run, one at a time.

1. **Claim** one due row: `UPDATE email_outbox SET attempts = attempts + 1, next_attempt_at = now() + 5 min WHERE id =
(SELECT id ... WHERE status = 'PENDING' AND next_attempt_at <= now() AND attempts < MAX ORDER BY next_attempt_at, id
LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`. The attempt is counted and the lease set **before** any network call;
   the statement commits at once, so **no database lock is held during the call**.
2. **Render** from `template_data` only (no other database read at send time).
3. **Send** with `Idempotency-Key: ramz-email-<outbox.id>` (stable for the row, never per attempt), 10 s timeout.
4. **Finish** with a fenced, conditional update (`WHERE id = ? AND status = 'PENDING' AND attempts = <claimed>`):
   `SENT` (+ `sent_at`, `provider_message_id`), retry (`next_attempt_at = now() + backoff`, `last_error_code`), or
   `FAILED` (+ code, `event: email_failed` error log). The fence stops a slow worker whose lease expired from
   overwriting a newer attempt's result.
5. **Backoff** 1, 2, 4, 8, 16, 32, 64 minutes, then 120 minutes, at most **12 attempts**: the last attempt happens
   about 14 hours after the first, safely inside Resend's 24-hour idempotency window (see 4.1).
6. **Circuit breaker for the run**: a transient provider error (network, timeout, 5xx, 429, auth/config 401/403) ends
   the run after that row. One outage costs one attempt per run, not 25.
7. Rows with attempts used up and an expired lease are closed as `FAILED 'ATTEMPTS_EXHAUSTED'` at the start of a run
   (same as refunds).
8. **Suppressed address**: before claiming, rows whose `to_email` is in `email_suppressions` (T5.5) are moved to
   `FAILED 'SUPPRESSED'` in one statement. This is the only extra read and it happens in SQL, not at send time.

Registered in `server.js` only when `config.email.enabled` (API key present), like the refund worker.

**Templates** (`email.templates.js`, pure): `render(kind, data) -> { subject, html, text }`. Arabic, `dir="rtl"
lang="ar"`, inline styles only, no images, no links except the tracking page (`BASE_URL/track`, no code in the URL).
Every value goes through `escapeHtml` (`& < > " '`) in HTML and through control/bidi stripping in both parts. The
subject is fixed text plus the ticket code, and the code must match `ticketCode`; CR/LF can never enter it. Amounts via
`shared/money.js`. Unknown `kind` or missing data -> permanent failure `TEMPLATE_INVALID` (a bug, not a retry).

**Tests** (real Postgres, provider adapter mocked with `vi.mock`, no network):

| Test                                             | Proves                                                                                                                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sends once                                       | one call, row `SENT`, `sent_at`, `provider_message_id`, a second run sends nothing                                                                                                                              |
| retry with backoff                               | 5xx/timeout -> `PENDING`, attempts 1, `next_attempt_at` about +1 min; then +2, +4 ...                                                                                                                           |
| permanent failure                                | 422 -> `FAILED`, code, error log, no further call                                                                                                                                                               |
| run stops on transient error                     | 3 due rows, provider 503 -> one call only                                                                                                                                                                       |
| lease / crash recovery                           | claim, then "crash" (no finish): nobody re-claims before the lease; after it, retried with the **same** idempotency key                                                                                         |
| two workers at once                              | 30 rows, 2 concurrent runs, 30 loop runs: every row sent exactly once, no row claimed twice                                                                                                                     |
| crash between state change and send              | sweeper commits ticket + outbox row, worker sends later: exactly one email for the ticket                                                                                                                       |
| send succeeded, marking SENT failed              | mark throws after the provider accepted: row stays leased, next claim re-sends with the same key; the mock models Resend's idempotency (same key returns the first id, no second "delivery"): one logical email |
| attempts exhausted, suppressed, template invalid | right terminal codes                                                                                                                                                                                            |
| templates (unit)                                 | `<script>`, `"><img onerror>`, CR/LF, `‮` in name/service/branch are escaped/stripped in html, text and subject                                                                                                 |

Each key test is shown red by breaking the guarded behaviour (no SKIP LOCKED, attempt counted after the call, key per
attempt, no fence, no circuit breaker), then reverted.

### T5.5 Resend adapter, webhook, suppression, configuration

- **Adapter** `email.provider.js`: `send({ to, subject, html, text, idempotencyKey, tags })` with the platform `fetch`
  to `https://api.resend.com/emails`, `Authorization: Bearer`, explicit `User-Agent` (Resend refuses requests without
  one), `AbortSignal.timeout(10_000)`. Returns `{ id }` or throws `ProviderError { status, code, retryAfterSeconds,
kind: 'transient' | 'permanent' | 'config' | 'idempotency' }`. Never logs or keeps the response body. Tags: `kind`
  and `outbox_id` only (no personal data). No SDK (ADR below).
- **Classification** (from the Resend error page, cited in 4.1): 2xx sent; 429 and 5xx, network, timeout -> transient;
  409 `concurrent_idempotent_requests` / `resource_locked` -> transient; 409 `invalid_idempotent_request` ->
  `FAILED 'IDEMPOTENCY_PAYLOAD_CHANGED'` for a human (the first request with that key was processed: re-sending with a
  new key could duplicate); 401/403 -> config (run stops, retried, `email_provider_config` error log: a wrong key or
  an unverified domain affects every row); other 4xx (400, 404, 422) -> permanent.
- **Webhook** `POST /webhooks/resend` (mounted next to the Moyasar webhook, before the JSON parser and CSRF, own rate
  limit, `express.raw({ type: 'application/json', limit: '64kb' })`):
  1. Svix verification with `node:crypto`: signed content `${svix-id}.${svix-timestamp}.${rawBody}`, key =
     base64-decoded part after `whsec_`, HMAC-SHA256, base64; compare against **every** `v1,` signature in the
     space-separated header with `timingSafeEqual` on equal-length buffers. Reject if the timestamp is more than
     **5 minutes** from our clock (either direction). Fail -> `401`, log `email_webhook_bad_signature` (no body).
  2. Dedupe: `webhook_events (provider 'resend', event_id = svix-id)` (existing table; Svix keeps the id on retries).
  3. `email.bounced` with `bounce.type = 'Permanent'` and `email.complained` -> upsert into `email_suppressions` and
     mark the matching outbox row (by `provider_message_id = data.email_id`). Transient/Undetermined bounces and
     `email.delivery_delayed` are only counted (log), never suppress (Q7). Everything else: `200`, ignored.
  4. Always `200` quickly after a valid signature, even when nothing matched (so Svix stops retrying).
- **Suppression: a table, not a column** (decision):
  ```sql
  CREATE TABLE email_suppressions (
    email text PRIMARY KEY CHECK (email = lower(email)),
    reason text NOT NULL CHECK (reason IN ('BOUNCE', 'COMPLAINT')),
    provider_event_id text NOT NULL,
    first_seen_at timestamptz(3) NOT NULL DEFAULT now(),
    last_seen_at timestamptz(3) NOT NULL DEFAULT now(),
    events integer NOT NULL DEFAULT 1 CHECK (events >= 1)
  );
  ```
  Why: "this address is bad" belongs to the **address**, not to one outbox row. A column on the outbox would flag only
  the email that bounced; the next booking with the same address would send again and bounce again (bounces hurt the
  domain's reputation), and admins would have to scan rows to find it. One row per address answers "is this ticket's
  address known bad?" with one indexed lookup for any ticket, old or new. Cost: one more table holding email
  addresses (retention in T8.4).
- **Admin view**: `GET /api/v1/admin/email-problems` (admin, limited): FAILED outbox rows (code, kind, ticket code,
  date) and tickets whose address is suppressed (reason, date); address shown per Q5. Badge "البريد غير صالح" on the
  admin ticket list.
- **Config** (`env.js`, zod, all optional, go together): `RESEND_API_KEY` (`^re_[A-Za-z0-9_]+$`), `EMAIL_FROM`
  (`Name <addr@domain>`; domain must not be `resend.dev` in production), `RESEND_WEBHOOK_SECRET` (`^whsec_[A-Za-z0-9+/=]+$`),
  optional `EMAIL_REPLY_TO`. Production: key set requires `EMAIL_FROM` and the webhook secret. `.env.example`
  documented. Secrets added to the logger redaction list (`apiKey`, `toEmail`, `to_email`, `to`).
- **Runbook**: DNS checklist (SPF include for Resend, DKIM CNAME/TXT records Resend shows, DMARC `p=none` with a report
  address first, then `quarantine`), Resend webhook setup, sandbox send test, alert queries. **Manual step, owner: the
  office's domain admin (name to be given by you).**
- **Tests**: adapter with a stubbed `fetch` (request shape, headers, key, timeout, each status mapped);
  signature (valid, wrong secret, tampered body, old/future timestamp, multiple signatures, `v2` only, missing headers,
  malformed base64, length mismatch); dedupe on replay; bounce -> suppression + outbox mark; worker skips suppressed.

### T5.6 Booking email (finish)

- Validation already done; add tests for the edge cases the brief names (254 limit, 64-char local part, upper-case
  normalization, leading/trailing spaces, IDN, `a@b`, `"a b"@c.d`, CR/LF injection `x@y.z\r\nBcc:`) and tighten the zod
  schema only if one of them passes when it should not (RFC-reasonable = `z.email()`'s HTML5-like pattern plus
  `max(254)` and local part `max(64)`).
- **No enumeration**: the booking answer never says whether an address was seen before or is suppressed; nothing public
  reads `email_suppressions`.
- **Bounced flag**: admin ticket list and email-problems page (T5.5) show the flag; employees never see email (ADR-036).

## 4. System design

### 4.1 Delivery semantics of the email worker

**Guarantee: at-least-once sending attempts, made effectively once by Resend's idempotency key, within a bounded
window.** Exactly-once delivery to an external API is impossible: the network can fail after Resend accepted the
email and before we hear back, and no local transaction can include Resend.

Resend supports `Idempotency-Key` on `POST /emails` (checked 2026-12-07 on
<https://resend.com/docs/dashboard/emails/idempotency-keys> and
<https://resend.com/docs/api-reference/emails/send-email>): up to 256 characters, kept **24 hours**; a retry with the
same key and the same body returns the first response "without actually sending the email again"; the same key with a
different body is `409 invalid_idempotent_request`; while the first request is still in progress, `409
concurrent_idempotent_requests` (safe to retry). Our key is `ramz-email-<outbox id>`: one per logical email, the same
for every attempt.

What happens when:

| Situation                                        | Result                                                                                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crash after the state change, before any claim   | The outbox row committed with the state change. The next run sends it. One email.                                                                     |
| Crash after claim, before the send               | Attempt counted, lease 5 min. After the lease the row is due again and sent. One email (one attempt "lost").                                          |
| Crash after Resend accepted, before marking SENT | Lease expires, row re-claimed, same key, same body (rendered from the same `template_data`) -> Resend returns the first id, sends nothing. One email. |
| Provider timeout (10 s)                          | Unknown outcome. Retried with backoff and the same key: either the first one counted (no resend) or this one sends. One email.                        |
| 5xx / 429 / network                              | Transient: backoff, run stops (circuit breaker). Honour `retry-after` when it is longer than the backoff.                                             |
| 4xx permanent (400/404/422)                      | `FAILED` with the code, error log. A human decides.                                                                                                   |
| 401/403                                          | Config problem (key, domain): retried, run stops, error log `email_provider_config`.                                                                  |
| Two worker instances                             | `FOR UPDATE SKIP LOCKED` in the claim: a row is never claimed twice while leased; the fenced finish rejects a stale worker's write.                   |

Where duplicates are still possible (documented, accepted): (a) a row re-sent more than 24 h after its first send
(prevented by capping the retry window at about 14 h; an admin retry of a FAILED row much later uses a new
idempotency suffix only by explicit action); (b) a deploy that changes a template between two attempts of the same
row: Resend answers `invalid_idempotent_request` and we stop the row for a human instead of risking a second email.

At-most-once (mark first, then send) was rejected: a crash after marking would silently lose the refund notice, and
the customer would think the money is missing (ADR-014's main risk).

### 4.2 Why the row is written in the same transaction as the state change

If the email were sent (or queued) after the commit, a crash in between would lose it; if it were queued before the
commit, a rollback would send an email about something that never happened. Same transaction = the email exists **iff**
the state change exists. `UNIQUE (ticket_id, kind)` makes the write idempotent when a state change is retried.

The worker **may** assume: the row describes a state change that committed; `template_data` holds everything the
template needs; `to_email` was validated and lowercased at booking. The worker **may not** assume: that the ticket is
still in that state (a timed-out notice may be sent after the refund already happened: correct, both happened), that
rows of one ticket are sent in order (a booking confirmation stuck in retries can arrive after a timeout notice; see
Q3), that `template_data` values are safe (customer and admin text: escaped), or that the address still works.

### 4.3 Failure modes and observability

Log events (ids, kinds, codes and counts only; never addresses, names or codes of tickets):
`email_sent` (info: outboxId, kind, attempts), `email_retry` (warn: outboxId, code, attempts, delayMinutes),
`email_failed` (error: outboxId, kind, code), `email_provider_config` (error), `email_run` (debug: counts),
`email_webhook_bad_signature` (warn), `email_suppressed` (info: reason, outboxId when matched),
`email_webhook_ignored` (debug: type).

Alerts for T8.3 (queries in the runbook):

- any `FAILED` row in the last 24 h (`email_failed` log line or `SELECT count(*) ... status = 'FAILED' AND created_at > now() - interval '1 day'`);
- oldest `PENDING` older than 30 minutes (`SELECT now() - min(created_at) FROM email_outbox WHERE status = 'PENDING'`);
- any `email_provider_config` line (wrong key or domain);
- bounce rate over 4 % or complaint rate over 0.1 % of sent emails in 7 days (from `email_suppressions` and
  `email_outbox`), the levels at which large mailbox providers start to throttle.

### 4.4 Capacity

Office volume: 3 branches, estimate 50 to 300 paid tickets a day in total. Each ticket produces 1 email (booking) and
rarely 2 more (timeout, refund): at most about 400 emails a day, under 1 per minute on average, peaks of a few per
minute. Resend's default limit is 10 requests per second per team.

Batch: 25 rows per 30-second run, sequential, so at most about 1 request per second from one instance (2 with two
instances), far under the limit. After a **6-hour provider outage**: roughly 100 rows queued. During the outage the
circuit breaker means each run spends one attempt on one row; no row nears 12 attempts in 6 h (a row's 12th attempt
comes about 14 h after its first). When Resend returns, rows come due over the next minutes as their backoffs end and
drain at 25 per 30 s: the backlog is gone in a few minutes at about 1 request per second. A 429 stops the run and
honours `retry-after`.

### 4.5 Threat model

| Threat                                      | Defence                                                                                                                                         |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML injection via name/service/branch      | `escapeHtml` on every value; no raw HTML from data; test with `<script>`, attribute breakouts, entities.                                        |
| Header injection (CR/LF into subject or to) | Subject = fixed text + validated ticket code; control characters stripped from all values; `to` re-validated before sending; JSON API, no SMTP. |
| Bidi/visual spoofing in text                | Strip `U+202A-202E`, `U+2066-2069` and controls from values (email and WhatsApp).                                                               |
| Forged or replayed webhook                  | Svix HMAC over the raw body, constant time, 5-minute timestamp window, dedupe on `svix-id`, only Permanent bounces and complaints change state. |
| Email enumeration (booking, `/track`)       | Booking answers never mention the address or its suppression; `/track` uses code + phone only; webhook answers 200/401 only.                    |
| Abuse of notify endpoint                    | Session + CSRF + role + ownership in SQL, per-staff limit, idempotent, no outbound message (system sends nothing to WhatsApp).                  |
| Secrets                                     | Env only, zod-validated, redacted in logs, never in errors or tests; webhook secret separate from the API key; no live key in tests.            |
| PII to Resend (PDPL, T8.4)                  | Sent: address, customer name, ticket code, service, branch, amount. Never phone, ID numbers, form answers. Privacy notice line drafted (Q4).    |
| PII in logs and events                      | Ids, kinds and codes only; logger redaction extended; `client_notified` event data is `{}`.                                                     |

## 5. ADRs to write

- ADR-039 Mark as notified: repository function outside the transition table, idempotent response, admin path.
- ADR-040 Email outbox worker: at-least-once with Resend idempotency keys, lease, fence, backoff cap below 24 h,
  circuit breaker.
- ADR-041 Resend adapter without SDK, webhook verification by hand with `node:crypto`, suppression table.
- Updates: ADR-012 (built), ADR-014 (provider details, guarantee), ADR-036 (dashboard list, message content), index,
  `history.md`, `security.md`, `runbook.md`, `.env.example`, `tasks.md`.

No new dependency is planned (platform `fetch` and `node:crypto` replace the `resend` and `svix` packages).

## 6. Findings (outside M5; not fixed unless M5 needs it)

1. **Local `main` is behind `origin/main`** (8175824 vs 7f0c458). The branch was cut from `origin/main`.
2. **`docker-compose.yml` password (`super_dev_test1234`) differs from `server/.env.example` (`ramz_dev_password`)**: a
   new developer who copies the example cannot connect. Your local `.env` works.
3. **Postgres version**: the brief says 16; Docker Compose and CI use 17. Nothing in M5 depends on the difference.
4. **`npm ci` warns that `argon2`'s install script is not in `allowScripts`**: it still works through its prebuilt
   binary; on a platform without one it would fail at runtime.
5. **`TICKET_TIMED_OUT` email amount is the ticket price**, the refund row holds the amount charged (ADR-028). With
   payment intents these are equal; if they ever differ, the email states the wrong refund. Noted for T5.4 templates
   (the template says "the amount paid", not "the amount refunded", for the timeout notice).
6. **`email_outbox` has no CHECK constraints**: fixed in T5.4 (needed for the worker's invariants).
7. **Found during T5.6: the booking email schema accepted a 65-character local part and a 240-character domain
   label** (RFC 5321: 64 and 63). Fixed in T5.6 (M5 scope). It still refuses internationalised domains (`.السعودية`,
   punycode `xn--`): kept as a known limit (ADR-041 update).
8. **`gh` CLI is not installed on this machine**: the PR was opened through the app instead.

## 7. Open questions (yours to decide)

1. **WhatsApp message content.** Today: customer name, service, code, branch (ADR-036). The brief: code and branch only.
   Recommendation: code, branch and service, **no name** (a wrong number receives less). Which?
2. **Admin "mark as notified"**: should the admin also see the phone and WhatsApp link (audited, like employees), or
   only mark? Recommendation: only mark.
3. **Stale emails**: rows queued since M3 (staging/dev) and rows stuck in retries. Should the worker skip a
   `BOOKING_CONFIRMED` older than 24 h (marked `FAILED 'STALE'`, not sent)? Timeout and refund notices: always send,
   however late? Recommendation: booking confirmation stale after 24 h; the other two always sent.
4. **PDPL**: keep the customer name in emails sent to Resend (ADR-014), or greet generically? Recommendation: keep the
   name; add to the privacy notice: "We use Resend (United States) to send booking and refund emails; it receives your
   email address, name, ticket code, service, branch and amount."
5. **Admins and the bounced address**: show the full address on the email-problems page (needed to fix a typo with the
   customer by phone), or masked? Recommendation: masked in the list, full on demand with an audit row.
6. **Sender**: the sending domain, From name and address (for example `مكتبة الرمز <no-reply@...>`), whether replies go
   to a monitored inbox (`EMAIL_REPLY_TO`), and **who owns the DNS step**.
7. **Bounces**: suppress only Permanent bounces and complaints; transient bounces are only counted. OK?
8. **Reminder thresholds**: from how many minutes after completion is an un-notified ticket "late" (red) on the
   dashboard? Recommendation: 30 minutes. Default report window 30 days?

## 8. Decisions (2026-12-07, by the product owner)

| #   | Decision                                                                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **WhatsApp message keeps name, service, code and branch** (as ADR-036 built it), not the brief's "code and branch only". Still never the phone, price, ID numbers or form answers. Control and bidi characters are stripped from every part.                   |
| 2   | **Admins see the phone and the WhatsApp link of a COMPLETED ticket**, audited exactly like employees (`ticket.contact_viewed` in the same transaction), and can mark it notified. Adds `GET /api/v1/admin/tickets/:ticketId/contact` (admin, limited) to T5.2. |
| 3   | **A `BOOKING_CONFIRMED` row older than 24 hours is not sent** (`FAILED 'STALE'`, info log). Timeout and refund notices have no age limit (they still stop after 12 attempts, like every row).                                                                  |
| 4   | **Keep the customer name in emails.** Privacy notice line for T8.4 as drafted in Q4.                                                                                                                                                                           |
| 5   | **Bounced address masked in the admin list** (`a***@d***.com`); the full address on request through a separate admin endpoint that writes an audit row (`ticket.email_viewed`).                                                                                |
| 6   | **Sender not chosen yet: build with placeholders.** `.env.example` documents the variables; the worker stays off until `RESEND_API_KEY` is set. DNS and the sandbox send test stay manual steps, owner to be named. Nothing is verified against real Resend.   |
| 7   | **Suppress only Permanent bounces and spam complaints.** Transient and undetermined bounces are logged and counted only.                                                                                                                                       |
| 8   | **An un-notified completed ticket is "late" 30 minutes after completion** (red on the dashboard); the delay report's default window is 30 days (1 to 90 allowed).                                                                                              |

**Status: approved with these decisions. Implementation order: T5.1, T5.2, T5.3, T5.4, T5.5, T5.6.**
