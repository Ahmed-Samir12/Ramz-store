-- Review S3 (ADR-042): data retention. Additive and safe while the app runs.
--
-- tickets.anonymized_at: when the retention job removed the customer's name, phone, email and answers from a closed
-- ticket. NULL = not anonymized. The money and status columns stay (accounts, reports).
ALTER TABLE "tickets" ADD COLUMN "anonymized_at" TIMESTAMPTZ(3);

-- Partial indexes: each holds only the rows the job still has to visit, so it shrinks to nothing as the job catches up
-- and the job never scans the whole table. Not CONCURRENTLY (Prisma runs a migration in one transaction); a plain build
-- blocks writes to the table for one scan (milliseconds at office volume).
CREATE INDEX tickets_retention_idx ON "tickets" (created_at)
WHERE anonymized_at IS NULL AND status IN ('COMPLETED', 'REFUNDED', 'CANCELLED');

-- Finished emails whose address and template data are still there.
CREATE INDEX email_outbox_retention_idx ON "email_outbox" (created_at)
WHERE status IN ('SENT', 'FAILED') AND to_email <> '';

-- webhook_events is deleted by age; it had no index on received_at.
CREATE INDEX webhook_events_received_at_idx ON "webhook_events" (received_at);

-- Rollback (code first, then):
--   DROP INDEX IF EXISTS webhook_events_received_at_idx;
--   DROP INDEX IF EXISTS email_outbox_retention_idx;
--   DROP INDEX IF EXISTS tickets_retention_idx;
--   ALTER TABLE "tickets" DROP COLUMN IF EXISTS "anonymized_at";
-- Rolling back does not bring removed data back: anonymization and deletion are permanent by design.
