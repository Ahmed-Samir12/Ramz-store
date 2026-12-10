// @ts-check
import { prisma } from '../../database/prisma.js';
import { LEASE_MINUTES, MAX_ATTEMPTS } from './refunds.policy.js';

/** @typedef {import('../../database/types.js').Db} Db */
/** @typedef {import('../../database/types.js').Actor} Actor */
/** @typedef {import('../../database/types.js').EventData} EventData */
/**
 * @typedef {object} RefundAttempt
 * @property {number} id
 * @property {string} status
 * @property {number | null} amountHalalas null = an old row without the charged amount: refused by the worker
 * @property {string} paymentId
 * @property {string | null} gatewayId
 * @property {number} ticketId
 */
/**
 * @typedef {object} TicketOfRefund
 * @property {number} id
 * @property {string} status
 * @property {string} publicCode
 * @property {string} customerName
 * @property {string} customerEmail
 * @property {string} serviceName
 * @property {string} branchName
 */
/**
 * @typedef {object} LockedRefund
 * @property {number} id
 * @property {string} status
 * @property {string} paymentId
 * @property {number | null} amountHalalas
 * @property {number} attempts the fencing token: only the attempt that holds this number may finish the row
 */
/**
 * @typedef {object} FailedRefund
 * @property {number} refundId
 * @property {number | null} amountHalalas
 * @property {number} attempts
 * @property {string | null} lastErrorCode
 * @property {Date} createdAt
 * @property {number} ticketId
 * @property {string} ticketCode
 * @property {string} ticketStatus
 * @property {string} serviceName
 * @property {string} branchName
 * @property {Date | null} timedOutAt
 */
/**
 * @typedef {object} TimedOutWithoutRefund
 * @property {number} ticketId
 * @property {string} ticketCode
 * @property {string} serviceName
 * @property {string} branchName
 * @property {number} priceHalalas
 * @property {Date | null} timedOutAt
 * @property {number | null} paidAmountHalalas
 */

// Reads, locks and writes of the refund worker. This file never changes ticket status: tickets.repository.js does
// (ADR-029). Lock order, always: ticket -> payment -> refund (the same as settle() and the sweeper).

// Picks ONE due refund and leases it, in one statement. SKIP LOCKED: two workers (or two app instances) never get
// the same row. attempts is counted NOW, before Moyasar is called, so a crash during the call still counts.
/**
 * @param {Db} [db]
 * @returns {Promise<{ id: number, attempts: number } | null>} attempts is the fencing token of this lease
 */
export async function claimNext(db = prisma) {
  /** @type {{ id: number, attempts: number }[]} */
  const rows = await db.$queryRaw`
    UPDATE refunds
    SET attempts = attempts + 1,
        next_attempt_at = now() + (${LEASE_MINUTES}::int * interval '1 minute')
    WHERE id = (
      SELECT id FROM refunds
      WHERE status = 'PENDING'::"RefundStatus"
        AND next_attempt_at <= now()
        AND attempts < ${MAX_ATTEMPTS}::int
      ORDER BY next_attempt_at, id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, attempts
  `;
  return rows[0] ?? null;
}

// Refunds whose attempts are used up and whose lease has ended: the process died during the last attempt.
/**
 * @param {Db} [db]
 * @returns {Promise<{ id: number, attempts: number }[]>}
 */
export function listExhausted(db = prisma) {
  return db.$queryRaw`
    SELECT id, attempts FROM refunds
    WHERE status = 'PENDING'::"RefundStatus"
      AND attempts >= ${MAX_ATTEMPTS}::int
      AND next_attempt_at <= now()
    ORDER BY id
    LIMIT 50
  `;
}

// Everything one attempt needs (no locks).
/**
 * @param {number} refundId
 * @param {Db} [db]
 * @returns {Promise<RefundAttempt | null>}
 */
export async function loadForAttempt(refundId, db = prisma) {
  /** @type {RefundAttempt[]} */
  const rows = await db.$queryRaw`
    SELECT r.id,
           r.status,
           r.amount_halalas AS "amountHalalas",
           p.id AS "paymentId",
           p.gateway_id AS "gatewayId",
           p.ticket_id AS "ticketId"
    FROM refunds r
    JOIN payments p ON p.id = r.payment_id
    WHERE r.id = ${refundId}
  `;
  return rows[0] ?? null;
}

// Which ticket does a payment of OURS belong to? Used to check that the Moyasar payment is really this ticket's.
/**
 * @param {string} paymentId
 * @param {Db} [db]
 * @returns {Promise<number | null>}
 */
export async function ticketIdOfPayment(paymentId, db = prisma) {
  /** @type {{ ticketId: number }[]} */
  const rows = await db.$queryRaw`
    SELECT ticket_id AS "ticketId" FROM payments WHERE id = ${paymentId}::uuid
  `;
  return rows[0]?.ticketId ?? null;
}

// Locks the ticket of a refund (first in the lock order) and returns what the email and the event need.
/**
 * @param {number} refundId
 * @param {Db} [db]
 * @returns {Promise<TicketOfRefund | null>}
 */
export async function lockTicketOfRefund(refundId, db = prisma) {
  /** @type {TicketOfRefund[]} */
  const rows = await db.$queryRaw`
    SELECT t.id,
           t.status::text AS status,
           t.public_code AS "publicCode",
           t.customer_name AS "customerName",
           t.customer_email AS "customerEmail",
           t.service_name_snapshot AS "serviceName",
           b.name_ar AS "branchName"
    FROM refunds r
    JOIN payments p ON p.id = r.payment_id
    JOIN tickets t ON t.id = p.ticket_id
    JOIN branches b ON b.id = t.branch_id
    WHERE r.id = ${refundId}
    FOR UPDATE OF t
  `;
  return rows[0] ?? null;
}

// Locks the refund row (last in the lock order). Returns null when it is gone.
/**
 * @param {number} refundId
 * @param {Db} [db]
 * @returns {Promise<LockedRefund | null>}
 */
export async function lockRefund(refundId, db = prisma) {
  /** @type {LockedRefund[]} */
  const rows = await db.$queryRaw`
    SELECT id, status, payment_id AS "paymentId", amount_halalas AS "amountHalalas", attempts
    FROM refunds WHERE id = ${refundId} FOR UPDATE
  `;
  return rows[0] ?? null;
}

// Review S6 (ADR-042): true while THIS attempt still holds the lease: the row is PENDING, nobody claimed it since
// (`attempts` unchanged) and the lease has not run out. Checked right before Moyasar is asked to refund, so a worker
// that stalled past its lease does not refund a payment that the next worker is handling (or has already refunded).
/**
 * @param {number} refundId
 * @param {number} attempts the fencing token from the claim
 * @param {Db} [db]
 * @returns {Promise<boolean>}
 */
export async function holdsLease(refundId, attempts, db = prisma) {
  /** @type {{ held: boolean }[]} */
  const rows = await db.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM refunds
      WHERE id = ${refundId}
        AND status = 'PENDING'::"RefundStatus"
        AND attempts = ${attempts}::int
        AND next_attempt_at > now()
    ) AS held
  `;
  return rows[0]?.held === true; // EXISTS always returns one row
}

// The three ways a PENDING refund leaves PENDING. All are conditional and FENCED on `attempts` (review S6, ADR-042,
// the same rule as the email worker, ADR-040): a row someone else already finished, or that another attempt has
// claimed since, is left alone and the call returns 0.
//
// ADR-034: Moyasar answers a refund with the PAYMENT (no separate refund id), so gateway_refund_id holds the
// gateway payment id. The database requires a value for SUCCEEDED rows.
/**
 * @param {number} refundId
 * @param {number} attempts the fencing token from the claim
 * @param {string} gatewayRefundId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function markSucceeded(refundId, attempts, gatewayRefundId, db = prisma) {
  return db.$executeRaw`
    UPDATE refunds
    SET status = 'SUCCEEDED'::"RefundStatus", gateway_refund_id = ${gatewayRefundId}, last_error_code = NULL
    WHERE id = ${refundId} AND status = 'PENDING'::"RefundStatus" AND attempts = ${attempts}::int
  `;
}

/**
 * @param {number} refundId
 * @param {number} attempts the fencing token from the claim
 * @param {string} errorCode
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function markFailed(refundId, attempts, errorCode, db = prisma) {
  return db.$executeRaw`
    UPDATE refunds
    SET status = 'FAILED'::"RefundStatus", last_error_code = ${errorCode}
    WHERE id = ${refundId} AND status = 'PENDING'::"RefundStatus" AND attempts = ${attempts}::int
  `;
}

/**
 * @param {number} refundId
 * @param {number} attempts the fencing token from the claim
 * @param {string} errorCode
 * @param {number} delayMinutes
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function scheduleRetry(refundId, attempts, errorCode, delayMinutes, db = prisma) {
  return db.$executeRaw`
    UPDATE refunds
    SET next_attempt_at = now() + (${delayMinutes}::int * interval '1 minute'), last_error_code = ${errorCode}
    WHERE id = ${refundId} AND status = 'PENDING'::"RefundStatus" AND attempts = ${attempts}::int
  `;
}

// For refunds whose ticket does not move (a duplicate charge, a payment after cancellation). Ids and amounts only.
/**
 * @param {number} ticketId
 * @param {string} type
 * @param {EventData} data
 * @param {Db} [db]
 * @param {Actor} [actor]
 * @returns {Promise<number>}
 */
export function addEvent(ticketId, type, data, db = prisma, actor = { type: 'SYSTEM', id: null }) {
  return db.$executeRaw`
    INSERT INTO ticket_events (ticket_id, type, actor_type, actor_id, data)
    VALUES (${ticketId}, ${type}, ${actor.type}, ${actor.id}, ${JSON.stringify(data)}::jsonb)
  `;
}

// ADR-014: queued in the SAME transaction as the state change. Only what the template needs.
/**
 * @param {TicketOfRefund} ticket
 * @param {number} amountHalalas
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function queueRefundedEmail(ticket, amountHalalas, db = prisma) {
  const data = JSON.stringify({
    customerName: ticket.customerName,
    publicCode: ticket.publicCode,
    serviceName: ticket.serviceName,
    branchName: ticket.branchName,
    amountHalalas,
  });
  return db.$executeRaw`
    INSERT INTO email_outbox (kind, to_email, ticket_id, template_data)
    VALUES ('TICKET_REFUNDED'::"EmailKind", ${ticket.customerEmail}, ${ticket.id}, ${data}::jsonb)
    ON CONFLICT (ticket_id, kind) DO NOTHING
  `;
}

// ---- the admin queue (T4.10 part 2, ADR-035) ----------------------------------------------------------------------
// No customer data: an admin fixing money needs the code, the amount and why it failed, not a name or a phone.

// Every refund the worker gave up on, whatever state its ticket is in. A duplicate charge or a late payment is
// refunded without moving its ticket, so a queue of REFUND_FAILED tickets alone would never show that money.
/**
 * @param {number} limit
 * @param {Db} [db]
 * @returns {Promise<FailedRefund[]>}
 */
export function listFailedRefunds(limit, db = prisma) {
  return db.$queryRaw`
    SELECT r.id AS "refundId",
           r.amount_halalas AS "amountHalalas",
           r.attempts,
           r.last_error_code AS "lastErrorCode",
           r.created_at AS "createdAt",
           t.id AS "ticketId",
           t.public_code AS "ticketCode",
           t.status::text AS "ticketStatus",
           t.service_name_snapshot AS "serviceName",
           b.name_ar AS "branchName",
           t.timed_out_at AS "timedOutAt"
    FROM refunds r
    JOIN payments p ON p.id = r.payment_id
    JOIN tickets t ON t.id = p.ticket_id
    JOIN branches b ON b.id = t.branch_id
    WHERE r.status = 'FAILED'::"RefundStatus"
    ORDER BY r.created_at, r.id
    LIMIT ${limit}::int
  `;
}

// TIMED_OUT is a stop on the way to REFUND_PENDING that the sweeper passes through in ONE transaction, so a ticket
// still sitting here has no refund row: it timed out without a PAID payment (ADR-033), or someone edited the data.
/**
 * @param {number} limit
 * @param {Db} [db]
 * @returns {Promise<TimedOutWithoutRefund[]>}
 */
export function listTimedOutWithoutRefund(limit, db = prisma) {
  return db.$queryRaw`
    SELECT t.id AS "ticketId",
           t.public_code AS "ticketCode",
           t.service_name_snapshot AS "serviceName",
           b.name_ar AS "branchName",
           t.price_halalas AS "priceHalalas",
           t.timed_out_at AS "timedOutAt",
           (SELECT p.amount_halalas FROM payments p
             WHERE p.ticket_id = t.id AND p.status = 'PAID'::"PaymentStatus") AS "paidAmountHalalas"
    FROM tickets t
    JOIN branches b ON b.id = t.branch_id
    WHERE t.status = 'TIMED_OUT'::"TicketStatus"
      AND NOT EXISTS (
        SELECT 1 FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE p.ticket_id = t.id
      )
    ORDER BY t.timed_out_at, t.id
    LIMIT ${limit}::int
  `;
}

// First in the lock order. Returns null when the ticket does not exist.
/**
 * @param {number} ticketId
 * @param {Db} [db]
 * @returns {Promise<{ id: number, status: string } | null>}
 */
export async function lockTicket(ticketId, db = prisma) {
  /** @type {{ id: number, status: string }[]} */
  const rows = await db.$queryRaw`
    SELECT id, status::text AS status FROM tickets WHERE id = ${ticketId} FOR UPDATE
  `;
  return rows[0] ?? null;
}

// FAILED -> PENDING with a fresh set of attempts. Conditional: a row that is not FAILED is left alone (returns 0).
/**
 * @param {number} refundId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function resetRefund(refundId, db = prisma) {
  return db.$executeRaw`
    UPDATE refunds
    SET status = 'PENDING'::"RefundStatus", attempts = 0, next_attempt_at = now(), last_error_code = NULL
    WHERE id = ${refundId} AND status = 'FAILED'::"RefundStatus"
  `;
}

// ADR-059: FAILED -> MANUAL, with who, when (database clock) and why. Conditional: a row that is not FAILED is left
// alone (returns 0), so a retry and a close at the same moment cannot both win.
/**
 * @param {number} refundId
 * @param {number} actorId
 * @param {string} note
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function closeRefundByHand(refundId, actorId, note, db = prisma) {
  return db.$executeRaw`
    UPDATE refunds
    SET status = 'MANUAL'::"RefundStatus", closed_at = now(), closed_by_id = ${actorId}::int, close_note = ${note}
    WHERE id = ${refundId} AND status = 'FAILED'::"RefundStatus"
  `;
}
