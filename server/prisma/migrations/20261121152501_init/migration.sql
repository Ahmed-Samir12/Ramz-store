-- CreateEnum
CREATE TYPE "EmployeeRole" AS ENUM ('EMPLOYEE', 'ADMIN');

-- CreateEnum
CREATE TYPE "AvailabilityPref" AS ENUM ('AVAILABLE', 'AWAY');

-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('UNPAID', 'PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'TIMED_OUT', 'REFUND_PENDING', 'REFUNDED', 'REFUND_FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "EmailKind" AS ENUM ('BOOKING_CONFIRMED', 'TICKET_TIMED_OUT', 'TICKET_REFUNDED');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "ServicePricingModel" AS ENUM ('FIXED', 'PER_UNIT', 'MONTHLY');

-- CreateEnum
CREATE TYPE "MonthlyPackageAgreementStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'RENEWAL_DUE', 'EXPIRED', 'CANCELLED');

-- CreateTable
CREATE TABLE "categories" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" SERIAL NOT NULL,
    "service_group_id" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "description_ar" TEXT NOT NULL,
    "pricing_model" "ServicePricingModel" NOT NULL DEFAULT 'FIXED',
    "price_halalas" INTEGER,
    "price_unit_label" TEXT,
    "required_docs_ar" TEXT[],
    "form_schema" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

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
CREATE TABLE "branches" (
    "id" SERIAL NOT NULL,
    "name_ar" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "address_ar" TEXT NOT NULL,
    "working_hours" TEXT NOT NULL,
    "phone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" SERIAL NOT NULL,
    "branch_id" INTEGER,
    "email" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "EmployeeRole" NOT NULL DEFAULT 'EMPLOYEE',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "availability_pref" "AvailabilityPref" NOT NULL DEFAULT 'AVAILABLE',
    "last_seen_at" TIMESTAMPTZ(3),
    "max_open_tickets" INTEGER NOT NULL DEFAULT 3,
    "last_assigned_at" TIMESTAMPTZ(3),
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tickets" (
    "id" SERIAL NOT NULL,
    "public_code" TEXT NOT NULL,
    "service_id" INTEGER NOT NULL,
    "service_name_snapshot" TEXT NOT NULL,
    "price_halalas" INTEGER NOT NULL,
    "branch_id" INTEGER NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "customer_email" TEXT NOT NULL,
    "employee_id" INTEGER,
    "status" "TicketStatus" NOT NULL DEFAULT 'UNPAID',
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(3),
    "due_at" TIMESTAMPTZ(3),
    "assigned_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "timed_out_at" TIMESTAMPTZ(3),
    "notified_at" TIMESTAMPTZ(3),
    "notified_by_id" INTEGER,
    "monthly_package_agreement_id" UUID,
    "pricing_model_snapshot" "ServicePricingModel" NOT NULL,
    "unit_price_halalas" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "price_unit_label_snapshot" TEXT,
    "period_start_at" TIMESTAMPTZ(3),
    "period_end_at" TIMESTAMPTZ(3),

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "ticket_id" INTEGER NOT NULL,
    "gateway_id" TEXT,
    "amount_halalas" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(3),

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" SERIAL NOT NULL,
    "payment_id" UUID NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "gateway_refund_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_error_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_events" (
    "id" SERIAL NOT NULL,
    "ticket_id" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" INTEGER,
    "data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" SERIAL NOT NULL,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_outbox" (
    "id" SERIAL NOT NULL,
    "kind" "EmailKind" NOT NULL,
    "to_email" TEXT NOT NULL,
    "ticket_id" INTEGER,
    "template_data" JSONB NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),
    "last_error_code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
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
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "services_slug_key" ON "services"("slug");

-- CreateIndex
CREATE INDEX "services_service_group_id_active_sort_order_idx" ON "services"("service_group_id", "active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "service_groups_slug_key" ON "service_groups"("slug");

-- CreateIndex
CREATE INDEX "service_groups_category_id_active_sort_order_idx" ON "service_groups"("category_id", "active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "branches_slug_key" ON "branches"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "employees_email_key" ON "employees"("email");

-- CreateIndex
CREATE INDEX "employees_branch_id_active_idx" ON "employees"("branch_id", "active");

-- CreateIndex
CREATE UNIQUE INDEX "tickets_public_code_key" ON "tickets"("public_code");

-- CreateIndex
CREATE INDEX "tickets_status_due_at_idx" ON "tickets"("status", "due_at");

-- CreateIndex
CREATE INDEX "tickets_employee_id_status_idx" ON "tickets"("employee_id", "status");

-- CreateIndex
CREATE INDEX "tickets_branch_id_status_idx" ON "tickets"("branch_id", "status");

-- CreateIndex
CREATE INDEX "tickets_monthly_package_agreement_id_idx" ON "tickets"("monthly_package_agreement_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_gateway_id_key" ON "payments"("gateway_id");

-- CreateIndex
CREATE INDEX "payments_ticket_id_idx" ON "payments"("ticket_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_payment_id_key" ON "refunds"("payment_id");

-- CreateIndex
CREATE INDEX "refunds_status_next_attempt_at_idx" ON "refunds"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "ticket_events_ticket_id_created_at_idx" ON "ticket_events"("ticket_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_provider_event_id_key" ON "webhook_events"("provider", "event_id");

-- CreateIndex
CREATE INDEX "email_outbox_status_next_attempt_at_idx" ON "email_outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_outbox_ticket_id_kind_key" ON "email_outbox"("ticket_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "monthly_package_agreements_public_code_key" ON "monthly_package_agreements"("public_code");

-- CreateIndex
CREATE INDEX "monthly_package_agreements_status_current_period_end_at_idx" ON "monthly_package_agreements"("status", "current_period_end_at");

-- AddForeignKey
ALTER TABLE "services" ADD CONSTRAINT "services_service_group_id_fkey" FOREIGN KEY ("service_group_id") REFERENCES "service_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_groups" ADD CONSTRAINT "service_groups_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_notified_by_id_fkey" FOREIGN KEY ("notified_by_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_monthly_package_agreement_id_fkey" FOREIGN KEY ("monthly_package_agreement_id") REFERENCES "monthly_package_agreements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monthly_package_agreements" ADD CONSTRAINT "monthly_package_agreements_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monthly_package_agreements" ADD CONSTRAINT "monthly_package_agreements_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---- services ----
ALTER TABLE "services"
ADD CONSTRAINT services_pricing_consistent
CHECK (
  price_halalas IS NOT NULL
  AND price_halalas > 0
  AND (
    (pricing_model = 'FIXED' AND price_unit_label IS NULL)
    OR (pricing_model IN ('PER_UNIT', 'MONTHLY') AND price_unit_label IS NOT NULL)
  )
);

ALTER TABLE "services"
ADD CONSTRAINT services_form_schema_is_object
CHECK (jsonb_typeof(form_schema) = 'object' AND pg_column_size(form_schema) <= 16384);

-- ---- employees ----
ALTER TABLE "employees"
ADD CONSTRAINT employees_capacity_range CHECK (max_open_tickets BETWEEN 1 AND 20),
ADD CONSTRAINT employees_employee_requires_branch CHECK (role <> 'EMPLOYEE' OR branch_id IS NOT NULL),
ADD CONSTRAINT employees_email_lowercase CHECK (email = lower(email));

-- ---- tickets ----
ALTER TABLE "tickets"
ADD CONSTRAINT tickets_price_nonnegative CHECK (price_halalas >= 0),
ADD CONSTRAINT tickets_quantity_positive CHECK (quantity >= 1),
ADD CONSTRAINT tickets_unit_price_nonnegative CHECK (unit_price_halalas >= 0),
ADD CONSTRAINT tickets_total_matches_unit
  CHECK (price_halalas::bigint = unit_price_halalas::bigint * quantity),
ADD CONSTRAINT tickets_fixed_quantity_one
  CHECK (pricing_model_snapshot <> 'FIXED' OR quantity = 1),
ADD CONSTRAINT tickets_period_valid
  CHECK (
    (period_start_at IS NULL) = (period_end_at IS NULL)
    AND (period_end_at IS NULL OR period_end_at > period_start_at)
  ),
ADD CONSTRAINT tickets_agreement_only_monthly
  CHECK (pricing_model_snapshot = 'MONTHLY' OR monthly_package_agreement_id IS NULL),
ADD CONSTRAINT tickets_open_has_employee
  CHECK (status NOT IN ('ASSIGNED', 'IN_PROGRESS') OR employee_id IS NOT NULL),
ADD CONSTRAINT tickets_paid_has_deadline
  CHECK (status IN ('UNPAID', 'CANCELLED') OR (paid_at IS NOT NULL AND due_at IS NOT NULL)),
ADD CONSTRAINT tickets_deadline_after_payment
  CHECK (due_at IS NULL OR paid_at IS NULL OR due_at > paid_at),
ADD CONSTRAINT tickets_completed_has_time
  CHECK (status <> 'COMPLETED' OR completed_at IS NOT NULL),
ADD CONSTRAINT tickets_timed_out_has_time
  CHECK (status <> 'TIMED_OUT' OR timed_out_at IS NOT NULL),
ADD CONSTRAINT tickets_assigned_has_time
  CHECK (status NOT IN ('ASSIGNED', 'IN_PROGRESS') OR assigned_at IS NOT NULL),
ADD CONSTRAINT tickets_in_progress_has_start
  CHECK (status <> 'IN_PROGRESS' OR started_at IS NOT NULL),
ADD CONSTRAINT tickets_unassigned_has_no_employee
  CHECK (status <> 'PAID_UNASSIGNED' OR employee_id IS NULL),
ADD CONSTRAINT tickets_notified_pair
  CHECK ((notified_at IS NULL) = (notified_by_id IS NULL)),
ADD CONSTRAINT tickets_details_is_object
  CHECK (jsonb_typeof(details) = 'object' AND pg_column_size(details) <= 16384);

-- Deadline sweeper (T4.9) and per-employee open count (T4.3).
CREATE INDEX tickets_open_due_idx ON "tickets" (due_at)
WHERE status IN ('PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS');

CREATE INDEX tickets_employee_open_idx ON "tickets" (employee_id)
WHERE status IN ('ASSIGNED', 'IN_PROGRESS');

-- Cancelling unpaid tickets after 30 minutes (T2.6): due_at is NULL for them.
CREATE INDEX tickets_unpaid_created_idx ON "tickets" (created_at) WHERE status = 'UNPAID';

-- ---- payments ----
ALTER TABLE "payments"
ADD CONSTRAINT payments_amount_positive CHECK (amount_halalas > 0),
ADD CONSTRAINT payments_currency_sar CHECK (currency = 'SAR'),
ADD CONSTRAINT payments_paid_has_time CHECK (status <> 'PAID' OR paid_at IS NOT NULL);

-- A ticket cannot have two successful payments.
CREATE UNIQUE INDEX payments_one_paid_per_ticket ON "payments" (ticket_id) WHERE status = 'PAID';

-- ---- refunds ----
ALTER TABLE "refunds"
ADD CONSTRAINT refunds_attempts_nonnegative CHECK (attempts >= 0),
ADD CONSTRAINT refunds_succeeded_has_gateway_id
  CHECK (status <> 'SUCCEEDED' OR gateway_refund_id IS NOT NULL);