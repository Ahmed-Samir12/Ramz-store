# ADR-033: The deadline sweeper

- **Status:** Accepted, 2026-12-05. Implements T4.9 of ADR-007 through the single writer of ADR-029.
- **Context:** A paid ticket that is not completed within 24 hours of payment must be timed out, the customer must be told, and the money must be queued for refund (FR-09). The build guide sketched one `UPDATE tickets ... RETURNING`, which ADR-029 and `tickets.guard.test.js` no longer allow outside `tickets.repository.js`.
- **Decision:**
  1. Every minute the job lists expired tickets (`PAID_UNASSIGNED`, `ASSIGNED`, `IN_PROGRESS` with `due_at <= now()`), oldest first, 50 at a time, at most 20 rounds per run.
  2. Each ticket is its own transaction: `lock_timeout` 5 s, `SELECT ... FOR UPDATE OF t SKIP LOCKED` with the status and deadline re-checked, `tickets.markTimedOut` (note: employee id and name, or `unassigned`), a `refunds` row with the amount actually charged, `tickets.markRefundPending`, and a `TICKET_TIMED_OUT` row in `email_outbox`.
  3. After the commits, `requestAssignment` runs for every branch where an employee lost a ticket (capacity freed).
  4. The status list is a SQL literal so the partial index `tickets_open_due_idx` is used.
- **Pros:** one failing ticket cannot stop the others; two instances never process the same ticket (SKIP LOCKED); complete versus timeout is settled by the row lock and two conditional updates (`due_at > now()` versus `due_at <= now()`); events, refund and email commit with the state change or not at all; freed capacity is used at once.
- **Cons:** one transaction per ticket means more round trips (irrelevant at office volume); a timeout can fire up to a minute late (accepted in ADR-007); a ticket that fails every time is retried every minute and logged as `timeout_failed`, and if 50 such tickets sit at the front of the list the run stops without reaching newer ones.
- **What can go wrong:**
  - A ticket with no PAID payment (should be impossible) is left in `TIMED_OUT` with a `noPaidPayment` note and an error log. The tracking page then promises an automatic refund that does not exist. T4.10's admin queue must list `TIMED_OUT` tickets without a refund row.
  - Until T4.10 exists, `refunds` rows are queued and not paid out. Live Moyasar keys stay blocked (`MOYASAR_ALLOW_LIVE`).
  - The email worker (T5.4) does not exist, so outbox rows only accumulate.
  - `now()` is the transaction start time. Every transaction here is short and bounded by the lock timeout.
- **Revisit when:** many app instances run with high volume (move to a queue), or services get their own deadlines (ADR-007).
