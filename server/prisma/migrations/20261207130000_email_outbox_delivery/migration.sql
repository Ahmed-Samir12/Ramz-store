-- T5.4 (ADR-040): what the email worker needs from email_outbox. Additive and safe while the app runs.
--
-- 1. The provider's id of a sent email (Resend `id`). The bounce/complaint webhook (T5.5) finds the row by it.
--    Nullable, no default: adding it does not rewrite the table. A UNIQUE index allows any number of NULLs.
ALTER TABLE "email_outbox" ADD COLUMN "provider_message_id" TEXT;
CREATE UNIQUE INDEX "email_outbox_provider_message_id_key" ON "email_outbox"("provider_message_id");

-- 2. Invariants the worker relies on. NOT VALID first (only new rows are checked, no long lock), then VALIDATE, which
--    scans existing rows without blocking writes.
ALTER TABLE "email_outbox"
  ADD CONSTRAINT email_outbox_attempts_nonnegative CHECK (attempts >= 0) NOT VALID,
  ADD CONSTRAINT email_outbox_sent_has_time CHECK (status <> 'SENT' OR sent_at IS NOT NULL) NOT VALID;
ALTER TABLE "email_outbox" VALIDATE CONSTRAINT email_outbox_attempts_nonnegative;
ALTER TABLE "email_outbox" VALIDATE CONSTRAINT email_outbox_sent_has_time;

-- Rollback (by hand; the previous code never reads any of this, so roll the code back first, then):
--   ALTER TABLE "email_outbox" DROP CONSTRAINT IF EXISTS email_outbox_sent_has_time;
--   ALTER TABLE "email_outbox" DROP CONSTRAINT IF EXISTS email_outbox_attempts_nonnegative;
--   DROP INDEX IF EXISTS "email_outbox_provider_message_id_key";
--   ALTER TABLE "email_outbox" DROP COLUMN IF EXISTS "provider_message_id";
