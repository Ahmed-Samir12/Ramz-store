-- ADR-059: an admin can close a FAILED refund that the worker can never pay ("the money was returned outside the
-- system"). Additive: a new enum value and three nullable columns. The CHECK compares status as text, so it does not
-- use the new enum value in the same transaction that adds it (PostgreSQL forbids that).
ALTER TYPE "RefundStatus" ADD VALUE 'MANUAL';

ALTER TABLE "refunds"
  ADD COLUMN "closed_at" TIMESTAMPTZ(3),
  ADD COLUMN "closed_by_id" INTEGER,
  ADD COLUMN "close_note" TEXT;

-- MANUAL <=> who, when and why are all recorded; the note is 10 to 500 characters.
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_manual_close_recorded" CHECK (
  (status::text = 'MANUAL') = (closed_at IS NOT NULL AND closed_by_id IS NOT NULL AND close_note IS NOT NULL)
  AND (closed_at IS NULL) = (closed_by_id IS NULL)
  AND (closed_at IS NULL) = (close_note IS NULL)
  AND (close_note IS NULL OR char_length(close_note) BETWEEN 10 AND 500)
);

ALTER TABLE "refunds" ADD CONSTRAINT "refunds_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
