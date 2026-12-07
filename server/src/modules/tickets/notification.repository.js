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

// ---- the admin report (T5.3) ---------------------------------------------------------------------------------------
// Ids, codes, times and staff names only: no customer data.

// Delay between completion and notification for tickets completed in the last `days` days and already notified.
// float8 casts: Postgres returns numeric for avg(), which the driver would hand over as a Decimal object.
export async function notificationDelayStats(days, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT count(*)::int AS "notifiedCount",
           (avg(extract(epoch FROM t.notified_at - t.completed_at)) / 60)::float8 AS "avgMinutes",
           (percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM t.notified_at - t.completed_at)) / 60)::float8
             AS "p90Minutes",
           (max(extract(epoch FROM t.notified_at - t.completed_at)) / 60)::float8 AS "maxMinutes"
    FROM tickets t
    WHERE t.status = 'COMPLETED'::"TicketStatus"
      AND t.notified_at IS NOT NULL
      AND t.completed_at >= now() - (${days}::int * interval '1 day')
  `;
  return rows[0];
}

// Completed tickets whose customer was not told, however old: the exact count and the oldest ones. Uses the partial
// index tickets_unnotified_idx (migration notification_reminders), which holds only these rows.
export async function outstandingNotifications({ limit, lateMinutes }, db = prisma) {
  const [counts, rows] = await Promise.all([
    db.$queryRaw`
      SELECT count(*)::int AS count,
             count(*) FILTER (WHERE completed_at <= now() - (${lateMinutes}::int * interval '1 minute'))::int AS late
      FROM tickets
      WHERE status = 'COMPLETED'::"TicketStatus" AND notified_at IS NULL
    `,
    db.$queryRaw`
      SELECT t.id AS "ticketId",
             t.public_code AS "publicCode",
             t.service_name_snapshot AS "serviceName",
             b.id AS "branchId",
             b.name_ar AS "branchName",
             t.employee_id AS "employeeId",
             e.full_name AS "employeeName",
             t.completed_at AS "completedAt",
             floor(extract(epoch FROM now() - t.completed_at) / 60)::int AS "waitingMinutes"
      FROM tickets t
      JOIN branches b ON b.id = t.branch_id
      LEFT JOIN employees e ON e.id = t.employee_id
      WHERE t.status = 'COMPLETED'::"TicketStatus" AND t.notified_at IS NULL
      ORDER BY t.completed_at, t.id
      LIMIT ${limit}::int
    `,
  ]);
  return { count: counts[0].count, late: counts[0].late, rows };
}
