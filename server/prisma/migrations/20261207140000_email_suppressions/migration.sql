-- T5.5 (ADR-041): addresses we must not email again. Written by the Resend webhook for a PERMANENT bounce or a spam
-- complaint (product decision 7); read by the email worker before every send and by the admin "email problems" list.
-- A new, empty table: safe while the app runs.
--
-- `email` is stored lower-cased (one row per mailbox, whatever case the customer typed). `ticket_id` is the ticket whose
-- email bounced (found through email_outbox.provider_message_id), so an admin can see which booking is affected.
CREATE TABLE "email_suppressions" (
  "email"               TEXT         NOT NULL,
  "reason"              TEXT         NOT NULL,
  "ticket_id"           INTEGER,
  "provider_message_id" TEXT,
  "created_at"          TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updated_at"          TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "email_suppressions_pkey" PRIMARY KEY ("email"),
  CONSTRAINT "email_suppressions_email_lower" CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254),
  CONSTRAINT "email_suppressions_reason" CHECK ("reason" IN ('BOUNCED', 'COMPLAINED')),
  CONSTRAINT "email_suppressions_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "email_suppressions_created_at_idx" ON "email_suppressions"("created_at");

-- Rollback (by hand; roll the code back first, the previous code never reads this table):
--   DROP TABLE IF EXISTS "email_suppressions";
