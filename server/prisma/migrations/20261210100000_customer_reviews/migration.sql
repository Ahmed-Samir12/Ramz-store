-- T8.8, ADR-058: customer reviews. Additive only (expand/contract, ADR-050): the running version never reads this
-- table, so it keeps working while this migration runs.
-- A review belongs to ONE completed ticket (verified by ticket code + phone in the app) and is shown on the homepage
-- only after an admin approves it. The words are never edited: an admin approves or hides.

CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'HIDDEN');

CREATE TABLE "reviews" (
  "id" SERIAL NOT NULL,
  "ticket_id" INTEGER NOT NULL,
  "display_name" TEXT NOT NULL,
  "rating" SMALLINT NOT NULL,
  "body" TEXT NOT NULL,
  "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
  "consent_at" TIMESTAMPTZ(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at" TIMESTAMPTZ(3),
  "decided_by_id" INTEGER,
  CONSTRAINT "reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT reviews_rating_range CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_name_length CHECK (char_length(display_name) BETWEEN 2 AND 40),
  CONSTRAINT reviews_body_length CHECK (char_length(body) BETWEEN 10 AND 600),
  CONSTRAINT reviews_decision_pair CHECK ((decided_at IS NULL) = (decided_by_id IS NULL)),
  CONSTRAINT reviews_pending_undecided CHECK (status <> 'PENDING' OR decided_at IS NULL)
);

-- One review per ticket.
CREATE UNIQUE INDEX "reviews_ticket_id_key" ON "reviews"("ticket_id");
-- The homepage (approved, newest first) and the admin queue (pending, oldest first).
CREATE INDEX "reviews_status_created_at_idx" ON "reviews"("status", "created_at");

ALTER TABLE "reviews" ADD CONSTRAINT "reviews_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
