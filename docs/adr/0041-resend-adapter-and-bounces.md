# ADR-041: Resend adapter, signed bounce webhook, suppression list

- **Status:** Accepted, 2026-12-07. **Amended by [ADR-044](0044-simpler-emails.md) (2026-12-08):** the adapter is used in production only; the bounce webhook, the suppression list and the admin email-problems view were removed. Implements T5.5. Builds on ADR-040 (the worker). Plan:
  [m5-notifications-plan.md](../plans/m5-notifications-plan.md) (decisions 5, 6 and 7).
- **Context:** The worker needs a real provider behind the contract `sendEmail(...) -> { id }` / `ProviderError`. A
  bounced or complaining address must not be emailed again (sender reputation, and the customer asked not to be). No
  Resend account exists yet: everything here is built from Resend's and Svix's documentation (read 2026-12-07) and is
  tested against fakes only.
- **Decision:**
  1. **Adapter** (`notifications/email.provider.js`, the only file that talks to Resend): `fetch` (no SDK, no new
     dependency), `POST https://api.resend.com/emails`, Bearer key, a `User-Agent` (Resend refuses requests without
     one), `Idempotency-Key`, a 10 s `AbortSignal.timeout`, `redirect: 'error'`. Sends `from`, `to` (one address),
     `subject`, `html`, `text`, optional `reply_to`, `tags`. Only the message id is read from a success; only a
     pattern-checked error `name` and a numeric `Retry-After` from a failure. Response bodies are never logged (they can
     repeat the address). A 2xx without a readable id counts as sent with a null id (a retry would get the same answer).
  2. **Webhook** `POST /webhooks/resend`, mounted before `express.json`, the session and CSRF, with its own 64 KB raw
     body limit and a rate limit. **Svix signature** verified with `node:crypto` (`${svix-id}.${svix-timestamp}.${raw}`,
     HMAC-SHA256 with the base64 key after `whsec_`, any `v1,` signature of the space-separated list, constant-time
     compare). Timestamp tolerance **5 minutes** (Svix libraries' value; not stated in Resend's docs). Checked against
     Svix's published example. Bad or missing signature, old timestamp, or no `RESEND_WEBHOOK_SECRET` -> 401. Each
     delivery is recorded in `webhook_events` (provider `resend`, `svix-id`) in the same transaction as its effect:
     redeliveries do nothing.
  3. **What suppresses** (decision 7): `email.bounced` with bounce type Permanent (compared without case: Resend's docs
     spell it both ways) and `email.complained`. Transient/Undetermined/unknown bounces are logged, never suppressed.
     The address comes from **our** `email_outbox` row found by `provider_message_id`, never from the payload: an event
     about an email we did not send (another app on the same Resend team) changes nothing.
  4. **`email_suppressions`** (migration `20261207140000_email_suppressions`): one lower-cased row per mailbox, reason,
     ticket, message id, first/last seen. The worker checks it before every send and fails the row `SUPPRESSED`.
  5. **Admin** (decision 5): `GET /api/v1/admin/email-problems` lists problems with **masked** addresses
     (`s***@domain`), no audit; `GET /api/v1/admin/tickets/:ticketId/email` returns the full address **only if it is
     suppressed** (404 otherwise) and writes `ticket.email_viewed` in the same transaction. Admin guards, per-admin rate
     limits (200 and 60 per 15 minutes).
  6. Settings: `EMAIL_REPLY_TO` (one bare address), `RESEND_WEBHOOK_SECRET` (`whsec_` + base64), both optional and
     validated by zod; documented in `.env.example`. DNS (SPF, DKIM, DMARC) is a manual step in `docs/runbook.md`.
- **Pros:** one small file to replace if the provider changes; no SDK supply-chain surface; forged or replayed webhooks
  change nothing; a mistaken payload cannot suppress (or reveal) an arbitrary address; addresses stay masked by default.
- **Cons / risks:**
  - **Not verified against real Resend.** Request shape, error names, `Retry-After`, the webhook payload (especially
    the bounce `type` strings) and the signature headers come from the docs only. The sandbox test in the runbook must
    be done before customers rely on emails.
  - A bounce that arrives before its row is marked SENT (the "mark SENT failed" case of ADR-040) is answered 200 and
    lost; the address will bounce again and be suppressed then. Accepted: rare and self-healing.
  - Suppression is permanent; there is no "unsuppress" screen. A customer who fixes their mailbox is unsuppressed by
    SQL (runbook). Typo'd addresses at booking time are T5.6's concern.
  - The masked list still shows the domain. Accepted: it is what tells an admin "gmial.com" is a typo.
- **Alternatives rejected:** the Resend SDK / `svix` package (dependency for ~40 lines); trusting `data.to` from the
  payload; suppressing on every bounce (a full mailbox is temporary); showing full addresses in the list.
- **Evidence:** `test/email.provider.test.js` (8, stubbed fetch), `test/resend.webhook.test.js` (18, incl. the Svix
  vector), `test/integration/email.bounces.int.test.js` (18, real app and Postgres). Mutations that turned tests red:
  signature check bypassed, worker ignoring suppression, reveal without the suppression join, every bounce
  suppressing, no audit row.

## Update 2026-12-07: T5.6 booking email and the bounced flag

- `booking.schemas.bookingEmail`: zod's email pattern plus the RFC 5321 lengths it did not check (64 before the
  `@`, 63 per domain label; 254 in total was already there), trimmed and lower-cased. Before this, a 65-character
  local part and a 240-character label were accepted. **Known limit:** internationalised domains (`user@مثال.السعودية`
  and its punycode `xn--` form) are refused by zod's pattern; the customer sees the normal invalid-email error. Rare
  for this business; revisit if a customer reports it.
- Found by the new tests before commit: zod runs `.refine` even after the email check failed, so the domain check
  crashed on `""` (it would have been a 500). The refinement no longer assumes an `@`.
- **No enumeration:** booking never reads `email_suppressions`; a suppressed address books exactly like any other and
  the answer never mentions email. A test pins the only two readers of the table (the notifications repository and the
  admin ticket list).
- **Flag:** the admin open-tickets list carries `emailProblem` (BOUNCED / COMPLAINED / null, never the address) and the
  page shows it in words; the notifications page lists the problems (masked) with an audited "show" button. Employees
  never see email (ADR-036).

## Update 2026-12-07: trying emails without a domain

There is no domain yet, so the system can be tried with three development scripts (runbook, "Trying the emails
before you own a domain"):

- `email:preview` renders to files, with no network.
- `email:send-test` sends one fake email through the real `attemptEmail` and adapter, using Resend's sandbox sender
  `onboarding@resend.dev`. Its `--again` option re-sends with the same key, which checks Resend's idempotency for real.
- `email:webhook-test` posts a locally signed event.

The send test claims its own row by id (`claimById`), never the oldest due row: a development database can hold
queued rows with real-looking addresses. `resetTestEmail` refuses rows that have a ticket. Both scripts refuse
`NODE_ENV=production`.

Pros: real API behaviour (errors, idempotency, test inboxes) can be checked before any DNS work.
Cons: the sandbox shows nothing about deliverability or our sender name.
