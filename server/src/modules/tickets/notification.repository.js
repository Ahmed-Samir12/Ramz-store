import { prisma } from '../../database/prisma.js';

// Reads for "the customer was notified" (T5.2, ADR-039). This file never writes a ticket: tickets.repository.js does.

// Who notified the customer and when, plus what the caller needs to say why a mark did not apply. No customer data.
export async function readNotification(ticketId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT t.id,
           t.public_code AS "publicCode",
           t.status::text AS status,
           t.employee_id AS "employeeId",
           t.notified_at AS "notifiedAt",
           t.notified_by_id AS "notifiedById",
           e.full_name AS "notifiedByName"
    FROM tickets t
    LEFT JOIN employees e ON e.id = t.notified_by_id
    WHERE t.id = ${ticketId}
  `;
  return rows[0] ?? null;
}

// The customer's contact for an ADMIN (product decision 2, 2026-12-07). Like the employee query (ADR-036), the phone
// is selected by SQL only for a COMPLETED ticket, so a service mistake cannot leak it for an open one.
export async function readContactForAdmin(ticketId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT t.id,
           t.public_code AS "publicCode",
           t.status::text AS status,
           t.service_name_snapshot AS "serviceName",
           b.name_ar AS "branchName",
           t.customer_name AS "customerName",
           CASE WHEN t.status = 'COMPLETED'::"TicketStatus" THEN t.customer_phone END AS "customerPhone",
           t.completed_at AS "completedAt",
           t.notified_at AS "notifiedAt",
           t.notified_by_id AS "notifiedById",
           e.full_name AS "notifiedByName"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    LEFT JOIN employees e ON e.id = t.notified_by_id
    WHERE t.id = ${ticketId}
  `;
  return rows[0] ?? null;
}
