# ADR-029: Ticket status has one writer (`tickets.repository.js`)

- **Status:** Accepted, 2026-12-03. Implements ADR-005 (T4.1).
- **Context:** Payments, the expiry job and (soon) assignment, the sweeper, the refund worker and the employee actions all change `tickets.status`. Each used its own SQL, so a rule such as "complete only before the deadline" could be written in one place and forgotten in another.
- **Decision:** `ticket-state.js` holds the transition table (pure). `tickets.repository.js` has one function per transition. Each is a conditional `UPDATE ... WHERE status = <expected>` (plus owner and deadline conditions where they apply), uses the database clock, and writes its `ticket_events` row in the same transaction only when a row actually changed. It returns `true` or `false`. `test/tickets.guard.test.js` fails if another source file updates the table.
- **Pros:** races are settled by the database (the second caller gets `false`); one place to review every status rule; events cannot be forgotten or duplicated.
- **Cons:** callers must handle `false` (it is a normal outcome, not an error); the batch expiry statement in `booking.repository.js` is a documented exception; the guard test is a regex over source text.
- **What can go wrong:** someone adds a status in the schema and forgets the table (the integration test compares the table with the database enum); a raw query with an unusual spelling slips past the regex (code review); `now()` inside a transaction is the transaction start time, so a long transaction compares the deadline against an older time.
- **Revisit when:** a second table needs the same pattern, or the expiry statement is moved into the repository.
