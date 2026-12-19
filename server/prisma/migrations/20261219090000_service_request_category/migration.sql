-- ADR-066 update (2026-12-19): a customer service request belongs to a CATEGORY (service type), not to a service group.
-- The request button is shown once at the end of each category page, so the customer never picks a group; the admin
-- chooses the group when creating the service.
-- Dropping service_group_id here is safe although migrations are expand-only (ADR-050): service_requests was created by
-- 20261218100000, which has never been in a release, so no running version reads the column. Both migrations ship
-- together. Rows made in development are kept (backfilled from their group).

ALTER TABLE "service_requests" ADD COLUMN "category_id" INTEGER;

UPDATE "service_requests" r
SET "category_id" = g."category_id"
FROM "service_groups" g
WHERE g."id" = r."service_group_id";

ALTER TABLE "service_requests" ALTER COLUMN "category_id" SET NOT NULL;
ALTER TABLE "service_requests" DROP COLUMN "service_group_id";

ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
