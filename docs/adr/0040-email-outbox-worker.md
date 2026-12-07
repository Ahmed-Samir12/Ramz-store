# ADR-040: Email outbox worker

- **Status:** Accepted, 2026-12-07. Implements T5.4 on top of ADR-014 (outbox written in the state change's
  transaction). Mirrors the refund worker (ADR-034). Plan: [m5-notifications-plan.md](../plans/m5-notifications-plan.md)
  (decisions 3, 4 and 6). The provider adapter is ADR-041 (T5.5).
- **Context:** Three writers already insert into `email_outbox` in the same transaction as their state change:
  booking confirmed (payments), timed out (sweeper), refunded (refund worker), each `ON CONFLICT (ticket_id, kind) DO
NOTHING`. Nothing sent them. Sending is a network call to a third party that can fail, time out, or succeed while we
  never hear back. No email database can offer "exactly once": the honest target is **at-least-once attempts, made
  effectively once by the provider's idempotency key**. Resend keeps an `Idempotency-Key` for 24 hours: the same key
  and body returns the first answer without sending; the same key with another body is a 409
  `invalid_idempotent_request`; a key still in flight is a 409 `concurrent_idempotent_requests` (docs read 2026-12-07).
  No Resend account exists yet (decision 6).
- **Decision:**
  1. **Claim** (`email.repository.claimNext`): one statement,
     `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1)`, that counts the attempt and sets a 5-minute
     lease (`next_attempt_at`) and **commits before the provider is called**. No transaction and no row lock is held
     during the call. A crash mid-call leaves a leased row that comes back after the lease, its attempt counted.
  2. **Render** only from `template_data` (no other read: the email says what was true at the state change). Values are
     zod-validated, stripped of control and bidi characters, HTML-escaped; the subject is fixed text plus a code that
     must match the ticket-code pattern, so no typed value can reach a header. Arabic, RTL, an HTML and a text part.
  3. **Send** with `Idempotency-Key: ramz-email-<outbox id>`, the same for every attempt, and tags `kind`, `outbox_id`.
  4. **Finish** fenced on the attempt number (`WHERE status = 'PENDING' AND attempts = <claimed>`): SENT with
     `sent_at` and the provider's message id; FAILED with a code; or a retry. A worker whose lease ended changes
     nothing.
  5. **Failures:** network/timeout, 429, 5xx and 409 concurrent -> retry, and **the run stops** (do not hammer an
     unwell provider). 401/403 -> retry, run stops, error log (key or domain problem, affects every row). 400/422/404
     -> FAILED. 409 `invalid_idempotent_request` -> FAILED `IDEMPOTENCY_PAYLOAD_CHANGED` (the first request was
     processed; sending again could duplicate). Bad template data -> `TEMPLATE_*`, bad address -> `INVALID_ADDRESS`,
     both without calling the provider. A non-provider error (database) is thrown; the lease retries it.
  6. **Backoff** 1, 2, 4 ... 64 minutes, then 120; `Retry-After` honoured up to the cap. At most 12 attempts (about 10
     hours, plus leases: a unit test proves the worst case stays inside the 24-hour key window). Then FAILED with an
     error log, for a human. Rows whose last attempt crashed are closed `ATTEMPTS_EXHAUSTED` at the start of a run.
  7. **Stale confirmations** (decision 3): a `BOOKING_CONFIRMED` row older than 24 hours (database clock) is FAILED
     `STALE` without sending. Timeout and refund notices have no age limit.
  8. **Throughput:** every 30 s, at most 25 per run per instance, one at a time: under 1 request/s against Resend's
     default 10/s per team. Several instances are safe (SKIP LOCKED + lease).
  9. **Off until configured:** `RESEND_API_KEY` and `EMAIL_FROM` go together (zod); `server.js` starts the job only
     when both exist and warns otherwise. Rows wait in the outbox meanwhile (and confirmations go stale after 24 h).
  10. **Privacy:** logs carry outbox id, kind, code and attempt count only. `toEmail`, `templateData` and `apiKey` are
      in the logger's redaction list. A database error is serialized without its message (an existing rule), so a
      constraint violation cannot print the row.
  11. Schema (`20261207130000_email_outbox_delivery`): `provider_message_id` (unique, for the T5.5 bounce webhook),
      CHECKs `attempts >= 0` and `status <> 'SENT' OR sent_at IS NOT NULL`, added `NOT VALID` then validated.
- **Pros:** the database settles who sends (no double claim, proven); no lock across the network; every unknown
  outcome is safe to retry; the circuit stop keeps a provider outage from burning attempts; failures are visible and
  final instead of silent; same shape as the refund worker, so one mental model.
- **Cons / risks:**
  - **The once-only guarantee is the provider's, and it lasts 24 hours.** A retry after that window could send twice;
    the backoff schedule is designed to finish well inside it, but a long outage of OUR worker (rows leased, process
    down for a day) followed by recovery is not covered. Accepted: worst case is a duplicate notice, not money.
  - Tested only against a **mock that models Resend's documented idempotency behaviour**. Real Resend behaviour (key
    retention, 409 names, Retry-After) is NOT verified: it needs the sandbox send test listed in the runbook.
  - A template change deployed while a row is mid-retry makes that row FAILED (`IDEMPOTENCY_PAYLOAD_CHANGED`) rather
    than resent. Accepted: rare, visible, and the safe side.
  - FAILED rows have no admin screen yet (T5.5 adds bounces; others are found through the error log / SQL).
  - One provider; no fallback provider. Adding one later would need its own idempotency story.
- **Alternatives rejected:** holding `FOR UPDATE` across the call (locks rows and a connection for up to the timeout);
  marking SENT before calling (a crash loses the email); a queue product (Redis/BullMQ: one more moving part and a second
  source of truth next to the outbox); a random key per attempt (turns every unknown outcome into a possible duplicate).
- **Evidence:** `test/integration/email.worker.int.test.js` (19 tests, real Postgres, provider mocked), including 30
  rounds of 12 concurrent claimers and 30 rounds of 4 concurrent workers. Mutation checks, each turned tests red:
  removing `SKIP LOCKED` (2 red), a per-attempt key (5 red), removing the fence (2 red), removing the lease (5 red),
  removing the circuit stop (2 red).
