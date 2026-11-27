# ADR-004: PostgreSQL as source of truth, money as integers

- **Status:** Accepted, 2026-10-28.
- **Decision:** Postgres holds all state. Money is stored as integer halalas with currency SAR. A ticket stores a price snapshot and service name snapshot at booking, so later price edits never change a paid ticket. All timestamps are `timestamptz` in UTC. The database clock (`now()`) is the only clock used for deadlines.
- **Pros:** transactions, constraints and locking are exactly what assignment, timeouts and refunds need.
- **Cons:** schema changes need migrations; a database must be operated and backed up.
- **What can go wrong:** rounding and timezone bugs. Mitigation: money helper functions with tests, no floats for money anywhere.
- **Update (ADR-024):** a ticket total is `unit price x quantity` in integers (`totalHalalas` in `shared/money.js`), computed only on the server, and refused with a 400 when it does not fit the 32-bit `price_halalas` column.
