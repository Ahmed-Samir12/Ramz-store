/*
  Warnings:

  - A unique constraint covering the columns `[gateway_intent_id]` on the table `payments` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "gateway_intent_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "payments_gateway_intent_id_key" ON "payments"("gateway_intent_id");
