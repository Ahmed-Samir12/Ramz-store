-- ADR-047: a staff member's own email change is confirmed by a link sent to the new address.
-- Additive and safe while the app runs: three nullable columns, two enum values, two CHECKs on columns that are all
-- NULL today. ALTER TYPE ... ADD VALUE runs inside a transaction on PostgreSQL 12+ (the values are not used here).
-- Rollback (only once no row uses the new values or columns):
--   ALTER TABLE "employees" DROP CONSTRAINT IF EXISTS employees_email_change_complete,
--     DROP CONSTRAINT IF EXISTS employees_pending_email_lowercase,
--     DROP COLUMN IF EXISTS pending_email, DROP COLUMN IF EXISTS email_change_token_hash,
--     DROP COLUMN IF EXISTS email_change_expires_at;
--   (PostgreSQL cannot drop enum values; unused values are harmless)
ALTER TYPE "EmailKind" ADD VALUE IF NOT EXISTS 'STAFF_EMAIL_CONFIRM';
ALTER TYPE "EmailKind" ADD VALUE IF NOT EXISTS 'STAFF_EMAIL_CHANGE_NOTICE';

ALTER TABLE "employees"
  ADD COLUMN "pending_email" TEXT,
  ADD COLUMN "email_change_token_hash" TEXT,
  ADD COLUMN "email_change_expires_at" TIMESTAMPTZ(3);

ALTER TABLE "employees"
  ADD CONSTRAINT employees_email_change_complete CHECK (
    (pending_email IS NULL) = (email_change_token_hash IS NULL)
    AND (pending_email IS NULL) = (email_change_expires_at IS NULL)
  ),
  ADD CONSTRAINT employees_pending_email_lowercase CHECK (pending_email = lower(pending_email));
