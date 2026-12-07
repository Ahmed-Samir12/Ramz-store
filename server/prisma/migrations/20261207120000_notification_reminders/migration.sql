-- T5.3: completed tickets whose customer was not notified yet (ADR-012 reminders, admin delay report).
-- Partial: it holds only the outstanding rows (a handful), so it stays tiny however many tickets are completed.
-- EXPLAIN on 50 000 tickets (500 outstanding): Seq Scan of the whole table (12 ms) before, Index Scan after.
-- Not CONCURRENTLY: Prisma runs a migration as one script and CONCURRENTLY cannot run in a transaction block. A plain
-- build blocks writes to tickets for the time of one table scan (tens of milliseconds at office volume). Deploy outside
-- opening hours if the table has grown to millions of rows.
-- Rollback: DROP INDEX IF EXISTS tickets_unnotified_idx;
CREATE INDEX tickets_unnotified_idx ON "tickets" (completed_at)
WHERE status = 'COMPLETED' AND notified_at IS NULL;
