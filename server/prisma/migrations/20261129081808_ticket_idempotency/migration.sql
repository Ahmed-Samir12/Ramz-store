/*
  Warnings:

  - A unique constraint covering the columns `[idempotency_key]` on the table `tickets` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "idempotency_key" UUID,
ADD COLUMN     "request_fingerprint" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "tickets_idempotency_key_key" ON "tickets"("idempotency_key");

ALTER TABLE "tickets"
  ADD CONSTRAINT tickets_fingerprint_with_key
  CHECK ((idempotency_key IS NULL) = (request_fingerprint IS NULL));