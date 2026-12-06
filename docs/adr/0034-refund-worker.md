# ADR-034: The refund worker

- **Status:** Accepted, 2026-12-06. Implements T4.10 (worker part) of ADR-008 through the single writer of ADR-029.
- **Context:** The sweeper (ADR-033) and `settle()` (ADR-028) queue rows in `refunds`; nothing paid them (`gateway.refundPayment` had no caller). Moyasar's refund endpoint (`POST /payments/:id/refund`, body `{ amount }`) returns the **payment object** with `refunded` and `refunded_at` updated. The docs read on 2026-12-06 show no refund id and no idempotency key.
- **Decision:**
  1. New module `modules/refunds/` (policy, repository, service, job). The job runs every minute and is registered only when Moyasar keys exist.
  2. **Claim with a lease:** one statement picks a due `PENDING` row with `FOR UPDATE SKIP LOCKED`, adds 1 to `attempts` and pushes `next_attempt_at` 10 minutes ahead, before any network call. A crash still counts as an attempt and nobody retries until the lease ends.
  3. **Fetch first, refund second:** `getPayment` before every attempt. `judge()` (pure) decides: already refunded -> record only; paid/captured -> refund; part-refunded, wrong currency, amount above the charge, any other status -> stop for a human. A timeout on the refund call is retried later, and the retry's fetch shows whether Moyasar had paid.
  4. The Moyasar payment must belong to the same ticket as the refund row (its description carries our payment id). A row with no positive amount never reaches Moyasar (ADR-028).
  5. Success: `refunds.status = SUCCEEDED`, `gateway_refund_id` = the gateway **payment id** (there is no other id, and the database requires a value). A ticket in `REFUND_PENDING` or `REFUND_FAILED` becomes `REFUNDED` via `tickets.markRefunded`, and a `TICKET_REFUNDED` email is queued in the same transaction. Duplicate charges and late payments only get a `refund_succeeded` event and no email.
  6. Failure: backoff 10, 20, 40, 80, 160 minutes, at most 6 attempts, then `FAILED` with a code, ticket `REFUND_FAILED`, and an error log (`event: refund_failed`). A row whose attempts ran out during a crash is closed by the next run (`ATTEMPTS_EXHAUSTED`).
  7. Lock order everywhere: ticket -> payment -> refund.
- **Pros:** no double refund even after a timeout; two instances never take the same row; a failure is visible, not silent.
- **Cons:** up to 6 attempts over about 5 hours before a human sees it; each attempt is an extra gateway read; one run handles at most 10 refunds.
- **What can go wrong:**
  - The response shape and the `refunded` field come from the docs, not from a sandbox run. Check them once with a real sandbox refund.
  - The status of a **partly** refunded payment is not documented. The worker trusts the `refunded` amount, not the status.
  - Until the admin queue exists (T4.10, second part), a `REFUND_FAILED` ticket can only be fixed with SQL.
  - A permanent 4xx (wrong key) burns attempts for every refund; watch `refund_retry` logs.
  - The email worker (T5.4) does not exist, so `TICKET_REFUNDED` rows only accumulate.
- **Revisit when:** Moyasar documents a refund idempotency key, or refund volume needs a real queue.
