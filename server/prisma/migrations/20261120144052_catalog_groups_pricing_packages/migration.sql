/*
  Warnings:

  - You are about to drop the column `latitude` on the `branches` table. All the data in the column will be lost.
  - You are about to drop the column `longitude` on the `branches` table. All the data in the column will be lost.
  - You are about to drop the column `category_id` on the `services` table. All the data in the column will be lost.
  - Added the required column `service_group_id` to the `services` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pricing_model_snapshot` to the `tickets` table without a default value. This is not possible if the table is not empty.
  - Added the required column `unit_price_halalas` to the `tickets` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "ServicePricingModel" AS ENUM ('FIXED', 'PER_UNIT', 'MONTHLY');

-- CreateEnum
CREATE TYPE "MonthlyPackageAgreementStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'RENEWAL_DUE', 'EXPIRED', 'CANCELLED');

-- DropForeignKey
ALTER TABLE "services" DROP CONSTRAINT "services_category_id_fkey";

-- DropIndex
DROP INDEX "services_category_id_active_idx";

-- AlterTable
ALTER TABLE "branches" DROP COLUMN "latitude",
DROP COLUMN "longitude";

-- AlterTable
ALTER TABLE "services" DROP COLUMN "category_id",
ADD COLUMN     "price_unit_label" TEXT,
ADD COLUMN     "pricing_model" "ServicePricingModel" NOT NULL DEFAULT 'FIXED',
ADD COLUMN     "service_group_id" INTEGER NOT NULL,
ALTER COLUMN "price_halalas" DROP NOT NULL;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "monthly_package_agreement_id" UUID,
ADD COLUMN     "period_end_at" TIMESTAMPTZ(3),
ADD COLUMN     "period_start_at" TIMESTAMPTZ(3),
ADD COLUMN     "price_unit_label_snapshot" TEXT,
ADD COLUMN     "pricing_model_snapshot" "ServicePricingModel" NOT NULL,
ADD COLUMN     "quantity" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "unit_price_halalas" INTEGER NOT NULL;

-- CreateTable
CREATE TABLE "service_groups" (
    "id" SERIAL NOT NULL,
    "category_id" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "service_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monthly_package_agreements" (
    "id" UUID NOT NULL,
    "public_code" TEXT NOT NULL,
    "service_id" INTEGER NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "customer_email" TEXT NOT NULL,
    "status" "MonthlyPackageAgreementStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "current_period_start_at" TIMESTAMPTZ(3),
    "current_period_end_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "monthly_package_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_groups_slug_key" ON "service_groups"("slug");

-- CreateIndex
CREATE INDEX "service_groups_category_id_active_sort_order_idx" ON "service_groups"("category_id", "active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "monthly_package_agreements_public_code_key" ON "monthly_package_agreements"("public_code");

-- CreateIndex
CREATE INDEX "monthly_package_agreements_status_current_period_end_at_idx" ON "monthly_package_agreements"("status", "current_period_end_at");

-- CreateIndex
CREATE INDEX "services_service_group_id_active_sort_order_idx" ON "services"("service_group_id", "active", "sort_order");

-- CreateIndex
CREATE INDEX "tickets_monthly_package_agreement_id_idx" ON "tickets"("monthly_package_agreement_id");

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_service_group_id_fkey" FOREIGN KEY ("service_group_id") REFERENCES "service_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_groups" ADD CONSTRAINT "service_groups_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_monthly_package_agreement_id_fkey" FOREIGN KEY ("monthly_package_agreement_id") REFERENCES "monthly_package_agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monthly_package_agreements" ADD CONSTRAINT "monthly_package_agreements_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monthly_package_agreements" ADD CONSTRAINT "monthly_package_agreements_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
