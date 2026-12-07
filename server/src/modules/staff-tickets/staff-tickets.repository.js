import { prisma } from '../../database/prisma.js';

// Reads for the employee ticket screens. This file never changes a ticket: tickets.repository.js does (ADR-029).
// EVERY query here filters on employee_id = the logged-in employee, so another employee's ticket is "not found",
// never "forbidden" (no way to tell which codes exist). Never on a code alone.

// The database clock, so a wrong clock on the employee's computer cannot mislead the countdown.
export async function dbNow(db = prisma) {
  const rows = await db.$queryRaw`SELECT clock_timestamp() AS now`;
  return rows[0].now;
}

// Three groups, in this order (T5.3, ADR-036 update):
//   0. open tickets, by deadline (they can still be lost);
//   1. completed tickets whose customer was NOT notified yet, however old, oldest first (the reminder: ADR-012);
//   2. completed and notified in the last `completedHours`, newest first.
// `notifyLate` uses the database clock. No customer data: the card needs the code, the service and the times.
export function listMine(employeeId, { completedHours, lateMinutes, limit }, db = prisma) {
  return db.$queryRaw`
    SELECT t.public_code AS "publicCode",
           t.status::text AS status,
           t.service_name_snapshot AS "serviceName",
           t.due_at AS "dueAt",
           t.assigned_at AS "assignedAt",
           t.started_at AS "startedAt",
           t.completed_at AS "completedAt",
           t.notified_at AS "notifiedAt",
           (t.notified_at IS NULL
            AND t.completed_at <= now() - (${lateMinutes}::int * interval '1 minute')) AS "notifyLate"
    FROM (
      SELECT t.*,
             CASE WHEN t.status IN ('ASSIGNED', 'IN_PROGRESS') THEN 0
                  WHEN t.notified_at IS NULL THEN 1
                  ELSE 2 END AS grp
      FROM tickets t
      WHERE t.employee_id = ${employeeId}
        AND (
          t.status IN ('ASSIGNED', 'IN_PROGRESS')
          OR (t.status = 'COMPLETED'::"TicketStatus" AND t.notified_at IS NULL)
          OR (t.status = 'COMPLETED'::"TicketStatus"
              AND t.completed_at > now() - (${completedHours}::int * interval '1 hour'))
        )
    ) t
    ORDER BY t.grp,
             CASE WHEN t.grp = 0 THEN t.due_at END,
             CASE WHEN t.grp = 1 THEN t.completed_at END,
             t.completed_at DESC,
             t.id
    LIMIT ${limit}::int
  `;
}

// One of MY tickets by its code. The phone is selected only for a completed ticket, so it cannot leak by a mistake in
// the service. The email is never selected: an employee has no use for it (ADR-014 sends it through the outbox).
export async function readMine(employeeId, publicCode, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT t.id,
           t.public_code AS "publicCode",
           t.status::text AS status,
           t.service_name_snapshot AS "serviceName",
           b.name_ar AS "branchName",
           t.customer_name AS "customerName",
           CASE WHEN t.status = 'COMPLETED'::"TicketStatus" THEN t.customer_phone END AS "customerPhone",
           t.details,
           t.paid_at AS "paidAt",
           t.due_at AS "dueAt",
           t.assigned_at AS "assignedAt",
           t.started_at AS "startedAt",
           t.completed_at AS "completedAt",
           t.notified_at AS "notifiedAt",
           t.notified_by_id AS "notifiedById",
           e.full_name AS "notifiedByName"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    LEFT JOIN employees e ON e.id = t.notified_by_id
    WHERE t.public_code = ${publicCode} AND t.employee_id = ${employeeId}
  `;
  return rows[0] ?? null;
}

// What an action needs: the id to act on and the branch to wake the assignment for.
export async function findMine(employeeId, publicCode, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id, branch_id AS "branchId"
    FROM tickets
    WHERE public_code = ${publicCode} AND employee_id = ${employeeId}
  `;
  return rows[0] ?? null;
}

// After a refused action: why? `pastDue` uses the database clock. `mine` is false when the ticket was moved to
// another employee in between (then the answer is "not found", like any ticket that is not mine).
export async function readState(ticketId, employeeId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT status::text AS status,
           (employee_id = ${employeeId}) AS mine,
           (due_at <= now()) AS "pastDue"
    FROM tickets
    WHERE id = ${ticketId}
  `;
  return rows[0] ?? null;
}
