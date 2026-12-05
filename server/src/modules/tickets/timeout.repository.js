import { prisma } from '../../database/prisma.js';

// Reads, locks and the two inserts of the sweeper. This file never changes ticket status: tickets.repository.js
// does (ADR-029).
//
// The status list is written as literals, NOT as a parameter array, on purpose: only a literal IN (...) lets
// Postgres match the partial index tickets_open_due_idx. Keep it equal to UNFINISHED_PAID_STATUSES
// (shared/ticket-status.js) and to the index predicate in the init migration.

// Cheap read, no locks: which tickets look expired right now. Oldest deadline first.
export function listExpiredTicketIds(limit, db = prisma) {
  return db.$queryRaw`
    SELECT id
    FROM tickets
    WHERE status IN ('PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS')
      AND due_at <= now()
    ORDER BY due_at, id
    LIMIT ${limit}::int
  `;
}

// Locks ONE ticket and re-checks status and deadline on the locked row. SKIP LOCKED: a ticket that a payment, an
// assignment or an employee action holds right now is left for the next run, never waited for. LEFT JOIN: an
// unassigned ticket has no employee. Only the ticket row is locked (OF t).
export async function lockExpiredTicket(ticketId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT t.id,
           t.public_code AS "publicCode",
           t.branch_id AS "branchId",
           t.employee_id AS "employeeId",
           e.full_name AS "employeeName",
           t.customer_name AS "customerName",
           t.customer_email AS "customerEmail",
           t.service_name_snapshot AS "serviceName",
           t.price_halalas AS "priceHalalas",
           b.name_ar AS "branchName"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    LEFT JOIN employees e ON e.id = t.employee_id
    WHERE t.id = ${ticketId}
      AND t.status IN ('PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS')
      AND t.due_at <= now()
    FOR UPDATE OF t SKIP LOCKED
  `;
  return rows[0] ?? null;
}

// The successful payment of the ticket (payments_one_paid_per_ticket allows at most one).
export async function findPaidPayment(ticketId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id, amount_halalas AS "amountHalalas"
    FROM payments
    WHERE ticket_id = ${ticketId} AND status = 'PAID'::"PaymentStatus"
  `;
  return rows[0] ?? null;
}

// ADR-028: the refund row stores the amount that was actually charged. The unique index on payment_id makes a
// second insert a no-op.
export function insertRefund(paymentId, amountHalalas, db = prisma) {
  return db.$executeRaw`
    INSERT INTO refunds (payment_id, amount_halalas)
    VALUES (${paymentId}::uuid, ${amountHalalas})
    ON CONFLICT (payment_id) DO NOTHING
  `;
}

// ADR-014: queued in the SAME transaction as the state change. The worker comes in T5.4.
// Only what the template needs: no phone, no ID numbers, no form answers.
export function queueTimedOutEmail(ticket, db = prisma) {
  const data = JSON.stringify({
    customerName: ticket.customerName,
    publicCode: ticket.publicCode,
    serviceName: ticket.serviceName,
    branchName: ticket.branchName,
    amountHalalas: ticket.priceHalalas,
  });
  return db.$executeRaw`
    INSERT INTO email_outbox (kind, to_email, ticket_id, template_data)
    VALUES ('TICKET_TIMED_OUT'::"EmailKind", ${ticket.customerEmail}, ${ticket.id}, ${data}::jsonb)
    ON CONFLICT (ticket_id, kind) DO NOTHING
  `;
}
