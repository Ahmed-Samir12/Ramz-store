# M5 Notifications (T5.1 to T5.6)

Branch `feat/m5-notifications`, cut from `origin/main` at `7f0c458`. One commit per task. Plan and product decisions:
[m5-notifications-plan.md](m5-notifications-plan.md).

## What changed and why

| Task | What                                                                                                                                                                                                                                                                                                                                | ADR            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| T5.1 | The WhatsApp link builder normalizes every Saudi mobile spelling and strips control and bidi characters from the message.                                                                                                                                                                                                           | ADR-036 update |
| T5.2 | "Mark as notified": an employee for their own COMPLETED ticket, or an admin. Idempotent, single writer (`tickets.repository`), `client_notified` event in the same transaction. Admin contact view (audited).                                                                                                                       | ADR-039        |
| T5.3 | Employee reminders for un-notified tickets, "late" after 30 minutes. Admin delay report (average, p90, max, oldest outstanding). One partial index, chosen with EXPLAIN.                                                                                                                                                            | ADR-039 update |
| T5.4 | Email outbox worker. Claim with SKIP LOCKED, plus a lease and an attempt count committed **before** the network call. Same idempotency key on every attempt. Finish fenced on the attempt number. Backoff with a cap, then FAILED. Arabic RTL templates (HTML + text) built only from `template_data`. Starts only when configured. | ADR-040        |
| T5.5 | Resend adapter using `fetch`, no SDK. Signed webhook `POST /webhooks/resend` (Svix check with `node:crypto`). Suppression list; the worker skips suppressed addresses. Admin "email problems" view, masked, with an audited reveal. Env vars checked with zod. DNS and sandbox checklist added to the runbook.                      | ADR-041        |
| T5.6 | Booking email schema: added the RFC 5321 lengths (64 before the `@`, 63 per domain label). Edge cases tested. No enumeration. Bounced flag on the admin views.                                                                                                                                                                      | ADR-041 update |

## Test evidence

- **Before M5:** 875 server tests, 229 client tests.
- **After M5:** 1099 server tests (71 files), 249 client tests (33 files), build OK. `npm run check` is green; ESLint and Prettier are clean.
- **Integration tests on real Postgres 17**, with no database mocks:
  - Mark as notified: about 45 tests, including the authorization matrix and 30 rounds × 12 concurrent markers.
  - Email worker: 19 tests, provider mocked. They include 30 rounds × 12 concurrent claimers and 30 rounds × 4 concurrent workers (every email requested exactly once).
  - Webhook, suppression and admin: 18 tests.
- **Mutation checks.** Each guard below was broken on purpose and tests turned red:
  - Repository conditions of mark-notified (status, owner, not yet notified).
  - Bidi stripping and the length cap of the WhatsApp message.
  - Worker: `SKIP LOCKED` removed (2 red), a new key per attempt (5 red), the fence removed (2 red), the lease removed (5 red), the circuit stop removed (2 red).
  - T5.5: signature check bypassed, worker ignoring suppression, reveal without the suppression join, every bounce suppressing, audit row removed.
- **Required failure tests:**
  - A crash between the state change and the send gives one email.
  - "Send succeeded but marking SENT failed" is retried safely: one delivery, and the first provider id is kept.
  - A permanent failure ends FAILED.
  - Lease recovery works.
- **Signature check:** the HMAC construction matches Svix's published test vector.
- **EXPLAIN** for the T5.3 index: [m5-t5.3-explain.md](m5-t5.3-explain.md). The outstanding list went from 12 ms (full scan, 50 000 tickets) to 0.5 ms.

## Migrations and rollback

Every migration is additive and safe while the app runs. Roll back the code first, then the SQL. The rollback SQL is
written in each migration file.

| Migration                               | What                                                                                                           | Rollback                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `20261207120000_notification_reminders` | Partial index `tickets_unnotified_idx`                                                                         | `DROP INDEX`                                   |
| `20261207130000_email_outbox_delivery`  | `provider_message_id` (unique); CHECK `attempts >= 0` and "SENT has `sent_at`", added NOT VALID then validated | drop the constraints, the index and the column |
| `20261207140000_email_suppressions`     | New table `email_suppressions`                                                                                 | `DROP TABLE`                                   |

## What can go wrong

- **Resend behaviour is not verified.** Everything was built from the docs and tested against fakes. This covers the
  request shape, error names, `Retry-After`, the webhook payload, the bounce type strings (the docs spell them two
  ways; the code compares without case) and the Svix headers. Real behaviour may differ. **Nothing email-related is
  production-ready until the sandbox test in the runbook passes.**
- **Once-only sending depends on Resend.** Resend keeps an idempotency key for 24 hours. The retry schedule ends in
  about 10 hours, but if the worker is down for more than a day with leased rows, an email may be sent twice.
- **Booking confirmations queued while email is off expire.** They go stale after 24 hours (decision 3), so turning
  the worker on later drops them, by design.
- **Some bounces can be lost.** A bounce that arrives before its row is marked SENT is ignored. The address bounces
  again next time and is suppressed then.
- **Suppression has no undo screen.** Removing an address is done with SQL (runbook).
- **Internationalised email domains are refused** (`.السعودية`, punycode). This is a known limit.
- **No admin screen for FAILED emails** other than bounces. They show up in the error log (`email_failed`) and with SQL.

## Manual steps left (not done)

1. **Resend account.** Owner TBD; there is no account yet (decision 6).
2. **DNS:** SPF, DKIM and DMARC (`p=none` first) for the sending domain. See the runbook section "Email sending setup".
3. **Secrets:** API key with sending access only, `EMAIL_FROM`, `EMAIL_REPLY_TO`, and the webhook plus
   `RESEND_WEBHOOK_SECRET`, all in the secret store.
4. **Sandbox send test on staging:** `delivered@`, `bounced@` and `complained@resend.dev`, a wrong signature, and an
   outage. Record the real `bounce.type`.
5. **T8.4 privacy notice line:** customers get booking, timeout and refund emails that include their name.

## Not verified

- Real Resend API and webhook behaviour (see above).
- Email rendering in real mail clients (Gmail, Outlook, iOS Mail) for RTL layout.
- The webhook behind the production proxy (the raw body must reach the app unchanged).
