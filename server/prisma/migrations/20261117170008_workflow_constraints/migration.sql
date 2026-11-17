
-- 1. Ticket price cannot be negative.
ALTER TABLE "tickets"
ADD CONSTRAINT tickets_price_nonnegative
CHECK (price_halalas >= 0);

-- 2. A payment must have a positive amount.
ALTER TABLE "payments"
ADD CONSTRAINT payments_amount_positive
CHECK (amount_halalas > 0);

-- 3. Assigned tickets must have an employee.
ALTER TABLE "tickets"
ADD CONSTRAINT tickets_open_has_employee
CHECK (
  status NOT IN ('ASSIGNED', 'IN_PROGRESS')
  OR employee_id IS NOT NULL
);

-- 4. Every paid ticket must have payment time and deadline.
ALTER TABLE "tickets"
ADD CONSTRAINT tickets_paid_has_deadline
CHECK (
  status IN ('UNPAID', 'CANCELLED')
  OR (
    paid_at IS NOT NULL
    AND due_at IS NOT NULL
  )
);

-- 5. Optimize deadline processing.
CREATE INDEX tickets_open_due_idx
ON "tickets" (due_at)
WHERE status IN (
  'PAID_UNASSIGNED',
  'ASSIGNED',
  'IN_PROGRESS'
);

-- 6. Optimize counting employees' open tickets.
CREATE INDEX tickets_employee_open_idx
ON "tickets" (employee_id)
WHERE status IN ('ASSIGNED', 'IN_PROGRESS');

-- 7. A ticket cannot have two successful payments.
CREATE UNIQUE INDEX payments_one_paid_per_ticket
ON "payments" (ticket_id)
WHERE status = 'PAID';
