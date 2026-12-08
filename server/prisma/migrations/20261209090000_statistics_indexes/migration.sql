-- M7 follow-up (ADR-047): indexes for the period filters of the statistics queries (docs/plans/m7-statistics-plan.md §5).
-- Measured on 300 000 tickets / 257 361 payments (synthetic, two years, database ramz_perf): every admin statistics
-- query did a Seq Scan of tickets or payments; with these indexes they become Bitmap/Index scans (numbers in the plan).
-- Partial (IS NOT NULL / PAID only): unpaid tickets and failed payments are never in a period, so they are not indexed.
-- Write cost: one extra index entry per state change that sets the column (paid, completed, timed out), once per ticket.
-- Not CONCURRENTLY: Prisma runs a migration in one transaction. A plain build blocks writes to tickets and payments for
-- one table scan (well under a second at office volume). Deploy outside opening hours if the tables reach millions.
-- Rollback:
--   DROP INDEX IF EXISTS tickets_paid_at_idx;
--   DROP INDEX IF EXISTS tickets_completed_at_idx;
--   DROP INDEX IF EXISTS tickets_timed_out_at_idx;
--   DROP INDEX IF EXISTS payments_paid_at_idx;
--   DROP INDEX IF EXISTS ticket_events_refund_at_idx;
CREATE INDEX tickets_paid_at_idx ON "tickets" (paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX tickets_completed_at_idx ON "tickets" (completed_at) WHERE completed_at IS NOT NULL;
CREATE INDEX tickets_timed_out_at_idx ON "tickets" (timed_out_at) WHERE timed_out_at IS NOT NULL;
CREATE INDEX payments_paid_at_idx ON "payments" (paid_at) WHERE status = 'PAID';
-- Refund success events only (a few per hundred tickets): lets the refunded total start from the events of the period
-- instead of dating every refund ever made (statistics.repository.js succeededRefundsIn).
CREATE INDEX ticket_events_refund_at_idx ON "ticket_events" (created_at) WHERE type IN ('refunded', 'refund_succeeded');
