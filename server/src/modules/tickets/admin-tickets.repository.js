import { prisma } from '../../database/prisma.js';

// Reads and locks of the admin ticket screens. This file never changes a ticket: tickets.repository.js does
// (ADR-029). Lock order, always: advisory branch lock -> branch (share) -> ticket -> employee. The first two are
// taken with the helpers of assignment.repository.js.

// Open tickets with the employee who holds them. NO customer data: an admin moving work needs the code, the service,
// the branch, the owner and the deadline.
export function listOpen(limit, db = prisma) {
  return db.$queryRaw`
    SELECT t.id AS "ticketId",
           t.public_code AS "publicCode",
           t.status::text AS status,
           t.service_name_snapshot AS "serviceName",
           t.branch_id AS "branchId",
           b.name_ar AS "branchName",
           t.employee_id AS "employeeId",
           e.full_name AS "employeeName",
           t.due_at AS "dueAt",
           t.assigned_at AS "assignedAt",
           es.reason AS "emailProblem"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    LEFT JOIN employees e ON e.id = t.employee_id
    -- T5.6 (ADR-041): the customer's address bounced permanently or complained. Only the reason, never the address.
    LEFT JOIN email_suppressions es ON es.email = lower(t.customer_email)
    WHERE t.status IN ('ASSIGNED', 'IN_PROGRESS')
    ORDER BY t.due_at, t.id
    LIMIT ${limit}::int
  `;
}

export async function dbNow(db = prisma) {
  const rows = await db.$queryRaw`SELECT clock_timestamp() AS now`;
  return rows[0].now;
}

// The branch of a ticket, read WITHOUT a lock: a ticket never changes branch, and the branch lock has to be taken
// before the ticket lock.
export async function readBranchOf(ticketId, db = prisma) {
  const rows =
    await db.$queryRaw`SELECT branch_id AS "branchId" FROM tickets WHERE id = ${ticketId}`;
  return rows[0] ?? null;
}

// The ticket row, locked until the transaction ends. A complete, the sweeper or another admin that holds it makes
// this wait (bounded by lock_timeout) and then see the NEW state.
export async function lockTicket(ticketId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id,
           public_code AS "publicCode",
           status::text AS status,
           employee_id AS "employeeId",
           (due_at <= now()) AS "pastDue"
    FROM tickets
    WHERE id = ${ticketId}
    FOR UPDATE
  `;
  return rows[0] ?? null;
}

// The target employee, locked, with every condition checked on the locked row: an EMPLOYEE of THIS branch who is
// active. A deactivation that holds the row makes this wait and then see `active = false` (the contract of ADR-031).
// `openCount` is derived, never stored (ADR-009).
export async function lockTarget(employeeId, branchId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT e.id,
           e.max_open_tickets AS "maxOpenTickets",
           (SELECT count(*)::int FROM tickets t
             WHERE t.employee_id = e.id AND t.status IN ('ASSIGNED', 'IN_PROGRESS')) AS "openCount"
    FROM employees e
    WHERE e.id = ${employeeId}
      AND e.branch_id = ${branchId}
      AND e.role = 'EMPLOYEE'
      AND e.active
    FOR UPDATE OF e
  `;
  return rows[0] ?? null;
}
