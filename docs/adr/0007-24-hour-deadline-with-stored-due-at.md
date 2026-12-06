# ADR-007: 24-hour deadline with a stored due_at and a database sweeper

- **Status:** Accepted, 2026-10-28. Clock start confirmed 2026-10-29: at payment.
- **Decision:** `due_at = paid_at + 24 hours`. A job runs every minute and selects tickets in `paid_unassigned`, `assigned` or `in_progress` whose `due_at` is in the past. Each moves to `timed_out` through a conditional update using `FOR UPDATE SKIP LOCKED`. The event note stores the employee id and name at that moment, or "unassigned".
- **Pros:** survives restarts, deterministic, one indexed query, easy to test with the fake clock helper.
- **Cons:** a timeout can fire up to a minute late.
- **What can go wrong:** an employee completes the ticket at the same moment as the timeout. Mitigation: both are conditional updates, so exactly one wins (test T4.11, done 2026-12-07: see the update in ADR-033). Clock skew is avoided by using the database clock.
- **Revisit when:** different services need different deadlines; move the hours into the `services` table.
