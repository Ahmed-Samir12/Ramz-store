# ADR-005: Ticket state machine and append-only event log

- **Status:** Accepted, 2026-10-28. Amended 2026-10-29 (added `paid_unassigned`).
- **Decision:** Statuses: `unpaid`, `paid_unassigned`, `assigned`, `in_progress`, `completed`, `timed_out`, `refund_pending`, `refunded`, `refund_failed`, `cancelled`. Allowed transitions live in one pure module. Every transition is a conditional `UPDATE ... WHERE status = <expected>` and writes a `ticket_events` row in the same transaction.
- **Pros:** illegal transitions are impossible, there is a full audit trail, races are settled by the database.
- **Cons:** more code than a status string; adding a state needs a migration and tests.
- **What can go wrong:** other code updating `status` directly. Mitigation: only the tickets service may change status, enforced by review and tests (task T4.1).
