
ALTER TABLE "services"
ADD CONSTRAINT "services_price_nonnegative"
CHECK ("price_halalas" >= 0);

ALTER TABLE "employees"
ADD CONSTRAINT "employees_capacity_range"
CHECK ("max_open_tickets" BETWEEN 1 AND 20);

ALTER TABLE "employees"
ADD CONSTRAINT "employees_employee_requires_branch"
CHECK (
  "role" <> 'EMPLOYEE'
  OR "branch_id" IS NOT NULL
);

ALTER TABLE "branches"
ADD CONSTRAINT "branches_coordinates_pair_and_range"
CHECK (
  (
    "latitude" IS NULL
    AND "longitude" IS NULL
  )
  OR
  (
    "latitude" IS NOT NULL
    AND "longitude" IS NOT NULL
    AND "latitude" BETWEEN -90 AND 90
    AND "longitude" BETWEEN -180 AND 180
  )
);
