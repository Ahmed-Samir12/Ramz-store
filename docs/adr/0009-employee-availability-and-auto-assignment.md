# ADR-009: Employee availability and automatic assignment

- **Status:** Accepted, 2026-10-29. Full specification: [../availability-and-assignment.md](../availability-and-assignment.md).
- **Decision:** Employees have a presence preference, a heartbeat and a capacity. The open-ticket count is derived by query and never stored as a counter. Assignment runs in a transaction holding a per-branch advisory lock. Candidates are ranked by fewest open tickets, then by longest time since last assignment.
- **Pros:** fair, race-free, explainable, no counter drift.
- **Cons:** the lock serializes assignment per branch (fine at this volume); heartbeat presence can flicker; the default capacity of 3 is a guess to tune.
- **What can go wrong:** everyone away means tickets wait in `paid_unassigned` while the deadline runs. Mitigation: admin alert after 15 minutes; the refund guarantee protects the client.
- **Alternatives rejected:** round robin (ignores load), employees claiming from a pool (slower, cherry-picking), a stored counter (drifts after crashes).
