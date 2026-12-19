-- ADR-066: customer requests for services that are not in the catalog yet. Additive only (expand/contract, ADR-050):
-- the running release never reads this table, so it keeps working while this migration runs, and a rollback of the
-- application leaves the table unused. Rolling the schema back = DROP TABLE service_requests and the two types (no
-- other table refers to this one).
-- services.required_docs_ar is NOT touched: the new release stops reading and writing it (expand step); a later
-- release drops it (contract step).

CREATE TYPE "ServiceRequestStatus" AS ENUM ('PENDING', 'IN_REVIEW', 'SERVICE_CREATED', 'REJECTED');
CREATE TYPE "ServiceRequestSource" AS ENUM ('WEBSITE');

CREATE TABLE "service_requests" (
  "id" SERIAL NOT NULL,
  "public_ref" TEXT NOT NULL,
  "service_group_id" INTEGER NOT NULL,
  "customer_name" TEXT NOT NULL,
  "customer_phone" TEXT NOT NULL,
  "requested_name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" "ServiceRequestStatus" NOT NULL DEFAULT 'PENDING',
  "source" "ServiceRequestSource" NOT NULL DEFAULT 'WEBSITE',
  "idempotency_key" UUID,
  "request_fingerprint" TEXT,
  "reviewed_at" TIMESTAMPTZ(3),
  "reviewed_by_id" INTEGER,
  "decided_at" TIMESTAMPTZ(3),
  "decided_by_id" INTEGER,
  "reject_reason" TEXT,
  "created_service_id" INTEGER,
  "notified_at" TIMESTAMPTZ(3),
  "notified_by_id" INTEGER,
  "anonymized_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "service_requests_pkey" PRIMARY KEY ("id"),

  -- The reference format the app generates (SR- and 8 characters without 0, 1, I, L, O).
  CONSTRAINT service_requests_ref_format CHECK (public_ref ~ '^SR-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  -- Lengths, the same limits as the API (service-requests.policy.js). Blank values are allowed only once anonymized.
  CONSTRAINT service_requests_name_length CHECK (
    char_length(customer_name) <= 80 AND (anonymized_at IS NOT NULL OR char_length(customer_name) >= 2)),
  CONSTRAINT service_requests_phone_format CHECK (
    (anonymized_at IS NOT NULL AND customer_phone = '') OR customer_phone ~ '^9665[0-9]{8}$'),
  CONSTRAINT service_requests_requested_name_length CHECK (char_length(requested_name) BETWEEN 2 AND 120),
  CONSTRAINT service_requests_description_length CHECK (
    char_length(description) <= 1000 AND (anonymized_at IS NOT NULL OR char_length(description) >= 10)),
  CONSTRAINT service_requests_reject_reason_length CHECK (reject_reason IS NULL OR char_length(reject_reason) <= 500),

  -- Who/when pairs: both set or both null.
  CONSTRAINT service_requests_reviewed_pair CHECK ((reviewed_at IS NULL) = (reviewed_by_id IS NULL)),
  CONSTRAINT service_requests_decided_pair CHECK ((decided_at IS NULL) = (decided_by_id IS NULL)),
  CONSTRAINT service_requests_notified_pair CHECK ((notified_at IS NULL) = (notified_by_id IS NULL)),

  -- The status decides which columns are set.
  CONSTRAINT service_requests_decided_status CHECK (
    (status IN ('SERVICE_CREATED', 'REJECTED')) = (decided_at IS NOT NULL)),
  CONSTRAINT service_requests_created_service_status CHECK (
    (status = 'SERVICE_CREATED') = (created_service_id IS NOT NULL)),
  CONSTRAINT service_requests_reject_reason_status CHECK (reject_reason IS NULL OR status = 'REJECTED'),
  CONSTRAINT service_requests_notified_status CHECK (notified_at IS NULL OR status = 'SERVICE_CREATED')
);

CREATE UNIQUE INDEX "service_requests_public_ref_key" ON "service_requests"("public_ref");
CREATE UNIQUE INDEX "service_requests_idempotency_key_key" ON "service_requests"("idempotency_key");
-- One service per request and one request per service: a second conversion cannot link another service.
CREATE UNIQUE INDEX "service_requests_created_service_id_key" ON "service_requests"("created_service_id");
-- The admin queue and its status filters, ordered by date; also the retention scan (created_at).
CREATE INDEX "service_requests_status_created_at_idx" ON "service_requests"("status", "created_at");

ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_service_group_id_fkey" FOREIGN KEY ("service_group_id") REFERENCES "service_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_created_service_id_fkey" FOREIGN KEY ("created_service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_notified_by_id_fkey" FOREIGN KEY ("notified_by_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
