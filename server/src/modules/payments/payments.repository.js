// @ts-check
import { prisma } from '../../database/prisma.js';

/** @typedef {import('../../database/types.js').Db} Db */
/** @typedef {import('../../database/types.js').EventData} EventData */
/**
 * @typedef {object} TicketForPayment
 * @property {number} id
 * @property {string} publicCode
 * @property {string} status
 * @property {number} priceHalalas
 * @property {Date} createdAt
 * @property {string} serviceName
 * @property {string} branchName
 * @property {boolean} branchActive
 * @property {boolean} pastCutoff
 */
/**
 * @typedef {object} TicketForSettle
 * @property {number} id
 * @property {string} publicCode
 * @property {string} status
 * @property {number} priceHalalas
 * @property {number} branchId
 * @property {string} customerName
 * @property {string} customerEmail
 * @property {string} serviceName
 * @property {string} branchName
 */
/** @typedef {{ id: string, gatewayId: string | null, status: string }} PaymentOfTicket */
/**
 * @typedef {object} LockedPayment
 * @property {string} id
 * @property {number} ticketId
 * @property {string} status
 * @property {string | null} gatewayId
 * @property {number} amountHalalas
 */

// Lock order everywhere in this module: ticket first, then payment(s). The expiry job does the same
// (tickets FOR UPDATE SKIP LOCKED, then payments), so the two can never deadlock.

/**
 * @param {string} publicCode
 * @param {number} cutoffMinutes
 * @param {Db} [db]
 * @returns {Promise<TicketForPayment | null>}
 */
export async function lockTicketByCode(publicCode, cutoffMinutes, db = prisma) {
  /** @type {TicketForPayment[]} */
  const rows = await db.$queryRaw`
    SELECT t.id, t.public_code AS "publicCode", t.status::text AS status,
           t.price_halalas AS "priceHalalas", t.created_at AS "createdAt",
           t.service_name_snapshot AS "serviceName", b.name_ar AS "branchName", b.active AS "branchActive",
           (t.created_at < now() - (${cutoffMinutes}::int * interval '1 minute')) AS "pastCutoff"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    WHERE t.public_code = ${publicCode}
    FOR UPDATE OF t
  `;
  return rows[0] ?? null;
}

/**
 * @param {number} ticketId
 * @param {Db} [db]
 * @returns {Promise<TicketForSettle | null>}
 */
export async function lockTicketById(ticketId, db = prisma) {
  /** @type {TicketForSettle[]} */
  const rows = await db.$queryRaw`
        SELECT t.id, t.public_code AS "publicCode", t.status::text AS status, t.price_halalas AS "priceHalalas",
           t.branch_id AS "branchId",
           t.customer_name AS "customerName", t.customer_email AS "customerEmail",
           t.service_name_snapshot AS "serviceName", b.name_ar AS "branchName"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    WHERE t.id = ${ticketId}
    FOR UPDATE OF t
  `;
  return rows[0] ?? null;
}

/**
 * @param {number} ticketId
 * @param {number} amountHalalas
 * @param {Db} [db]
 */
export function createPayment(ticketId, amountHalalas, db = prisma) {
  return db.payment.create({ data: { ticketId, amountHalalas }, select: { id: true } });
}

// Attempts that really reached the gateway or the customer. An attempt whose intent could not be created
// (Moyasar down) never counted: an outage must not lock a customer out of paying.
/**
 * @param {number} ticketId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export async function countAttempts(ticketId, db = prisma) {
  /** @type {{ count: number }[]} */
  const rows = await db.$queryRaw`
    SELECT count(*)::int AS count
    FROM payments
    WHERE ticket_id = ${ticketId}
      AND NOT (status = 'FAILED'::"PaymentStatus" AND gateway_intent_id IS NULL AND gateway_id IS NULL)
  `;
  return rows[0]?.count ?? 0; // count(*) always returns one row
}

/**
 * @param {string} paymentId
 * @param {string} intentId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function setIntentId(paymentId, intentId, db = prisma) {
  return db.$executeRaw`
    UPDATE payments SET gateway_intent_id = ${intentId}
    WHERE id = ${paymentId}::uuid AND gateway_intent_id IS NULL
  `;
}

// An attempt whose intent could not be created: nothing was ever charged, so it can only be PENDING with no gateway id.
/**
 * @param {string} paymentId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function failUnusedPayment(paymentId, db = prisma) {
  return db.$executeRaw`
    UPDATE payments SET status = 'FAILED'::"PaymentStatus"
    WHERE id = ${paymentId}::uuid AND status = 'PENDING'::"PaymentStatus" AND gateway_id IS NULL
  `;
}

// Which ticket a payment belongs to (no lock: only used to find what to lock).
/**
 * @param {string} paymentId
 * @param {Db} [db]
 */
export function findPaymentTicketId(paymentId, db = prisma) {
  return db.payment.findUnique({ where: { id: paymentId }, select: { id: true, ticketId: true } });
}

// A payment, only if it belongs to the ticket with this code (the ownership check of the customer endpoints).
/**
 * @param {string} paymentId
 * @param {string} publicCode
 * @param {Db} [db]
 * @returns {Promise<PaymentOfTicket | null>}
 */
export async function findPaymentOfTicket(paymentId, publicCode, db = prisma) {
  /** @type {PaymentOfTicket[]} */
  const rows = await db.$queryRaw`
    SELECT p.id, p.gateway_id AS "gatewayId", p.status::text AS status
    FROM payments p
    JOIN tickets t ON t.id = p.ticket_id
    WHERE p.id = ${paymentId}::uuid AND t.public_code = ${publicCode}
  `;
  return rows[0] ?? null;
}

/**
 * @param {string} paymentId
 * @param {Db} [db]
 * @returns {Promise<LockedPayment | null>}
 */
export async function lockPayment(paymentId, db = prisma) {
  /** @type {LockedPayment[]} */
  const rows = await db.$queryRaw`
    SELECT id, ticket_id AS "ticketId", status::text AS status, gateway_id AS "gatewayId",
           amount_halalas AS "amountHalalas"
    FROM payments
    WHERE id = ${paymentId}::uuid
    FOR UPDATE
  `;
  return rows[0] ?? null;
}

/**
 * @param {string} gatewayId
 * @param {Db} [db]
 */
export function findPaymentByGatewayId(gatewayId, db = prisma) {
  return db.payment.findUnique({ where: { gatewayId }, select: { id: true } });
}

/**
 * @param {string} paymentId
 * @param {string} gatewayId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function setGatewayId(paymentId, gatewayId, db = prisma) {
  return db.$executeRaw`
    UPDATE payments SET gateway_id = ${gatewayId}
    WHERE id = ${paymentId}::uuid AND gateway_id IS NULL
  `;
}

/**
 * @param {number} ticketId
 * @param {Db} [db]
 * @returns {Promise<boolean>}
 */
export async function hasPaidPayment(ticketId, db = prisma) {
  /** @type {{ paid: boolean }[]} */
  const rows = await db.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM payments WHERE ticket_id = ${ticketId} AND status = 'PAID'::"PaymentStatus"
    ) AS paid
  `;
  return rows[0]?.paid === true; // EXISTS always returns one row
}

/**
 * @param {string} paymentId
 * @param {string | null} gatewayId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function markPaymentPaid(paymentId, gatewayId, db = prisma) {
  return db.$executeRaw`
    UPDATE payments
    SET status = 'PAID'::"PaymentStatus", paid_at = now(), gateway_id = COALESCE(gateway_id, ${gatewayId})
    WHERE id = ${paymentId}::uuid AND status <> 'PAID'::"PaymentStatus"
  `;
}

// FAILED = "this payment did not pay the ticket". If money was taken anyway (a duplicate charge), a refund row
// exists for it, and the refund worker trusts Moyasar's status, not this column (ADR-027).
/**
 * @param {string} paymentId
 * @param {string | null} gatewayId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function markPaymentFailed(paymentId, gatewayId, db = prisma) {
  return db.$executeRaw`
    UPDATE payments
    SET status = 'FAILED'::"PaymentStatus", gateway_id = COALESCE(gateway_id, ${gatewayId})
    WHERE id = ${paymentId}::uuid AND status <> 'PAID'::"PaymentStatus"
  `;
}

// ADR-028: one local row per gateway attempt. The Moyasar form lets a customer retry (declined card, abandoned
// 3-D Secure) and every attempt carries the same metadata.payment_id, so a new gateway id gets its own PENDING row.
// ON CONFLICT: a gateway id is unique; if it already has a row, return that row.
/**
 * @param {number} ticketId
 * @param {string} gatewayId
 * @param {number} amountHalalas
 * @param {Db} [db]
 * @returns {Promise<{ id: string } | null>}
 */
export async function createAttemptPayment(ticketId, gatewayId, amountHalalas, db = prisma) {
  /** @type {{ id: string }[]} */
  const rows = await db.$queryRaw`
    INSERT INTO payments (id, ticket_id, gateway_id, amount_halalas, status)
    VALUES (gen_random_uuid(), ${ticketId}, ${gatewayId}, ${amountHalalas}, 'PENDING'::"PaymentStatus")
    ON CONFLICT (gateway_id) DO NOTHING
    RETURNING id
  `;
  return rows[0] ?? findPaymentByGatewayId(gatewayId, db);
}

// After a ticket is paid, its other attempts can never pay it. Failing them stops reconciliation from polling
// them for 24 hours. If such an attempt still completes later, settle() treats it as a duplicate and refunds it.
/**
 * @param {number} ticketId
 * @param {string} keepPaymentId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function failOtherPendingPayments(ticketId, keepPaymentId, db = prisma) {
  return db.$executeRaw`
    UPDATE payments
    SET status = 'FAILED'::"PaymentStatus"
    WHERE ticket_id = ${ticketId}
      AND id <> ${keepPaymentId}::uuid
      AND status = 'PENDING'::"PaymentStatus"
  `;
}

/**
 * @param {number} ticketId
 * @param {string} type
 * @param {EventData} data
 * @param {Db} [db]
 */
export function addEvent(ticketId, type, data, db = prisma) {
  return db.ticketEvent.create({ data: { ticketId, type, actorType: 'SYSTEM', data } });
}

// ADR-028: the refund row stores the amount that was actually CHARGED (gp.amount), which differs from the ticket
// price on a wrong-amount payment. The refund worker (T4.10) must refuse a row whose amount is null.
/**
 * @param {string} paymentId
 * @param {number} amountHalalas the amount actually charged
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function requestRefund(paymentId, amountHalalas, db = prisma) {
  return db.$executeRaw`
    INSERT INTO refunds (payment_id, amount_halalas) VALUES (${paymentId}::uuid, ${amountHalalas})
    ON CONFLICT (payment_id) DO NOTHING
  `;
}

// The email worker comes in T5.4; the row is queued now, in the same transaction as the payment (ADR-014).
/**
 * @param {TicketForSettle} ticket
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function queueBookingConfirmation(ticket, db = prisma) {
  const data = JSON.stringify({
    customerName: ticket.customerName,
    publicCode: ticket.publicCode,
    serviceName: ticket.serviceName,
    branchName: ticket.branchName,
    amountHalalas: ticket.priceHalalas,
  });
  return db.$executeRaw`
    INSERT INTO email_outbox (kind, to_email, ticket_id, template_data)
    VALUES ('BOOKING_CONFIRMED'::"EmailKind", ${ticket.customerEmail}, ${ticket.id}, ${data}::jsonb)
    ON CONFLICT (ticket_id, kind) DO NOTHING
  `;
}

// true when the event is new; false when Moyasar already delivered it.
/**
 * @param {string} eventId
 * @param {string} type
 * @param {Db} [db]
 * @returns {Promise<boolean>}
 */
export async function recordWebhookEvent(eventId, type, db = prisma) {
  /** @type {{ id: number }[]} */
  const rows = await db.$queryRaw`
    INSERT INTO webhook_events (provider, event_id, type) VALUES ('moyasar', ${eventId}, ${type})
    ON CONFLICT (provider, event_id) DO NOTHING
    RETURNING id
  `;
  return rows.length === 1;
}

// Only payments whose gateway id we know (the browser reported it, or a webhook/return page attached it).
// Abandoned page opens (no gateway id) used to fill the 20-row batch and starve real payments.
/**
 * @param {{ olderThanMinutes: number, limit: number }} options
 * @param {Db} [db]
 * @returns {Promise<{ id: string, gatewayId: string }[]>}
 */
export function listPaymentsToReconcile({ olderThanMinutes, limit }, db = prisma) {
  return db.$queryRaw`
    SELECT id, gateway_id AS "gatewayId"
    FROM payments
    WHERE status = 'PENDING'::"PaymentStatus"
      AND gateway_id IS NOT NULL
      AND created_at < now() - (${olderThanMinutes}::int * interval '1 minute')
      AND created_at > now() - interval '24 hours'
    ORDER BY created_at
    LIMIT ${limit}::int
  `;
}
