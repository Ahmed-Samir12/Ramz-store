// @ts-check
/** @typedef {import('../../database/types.js').Db} Db */
/** @typedef {import('../../database/types.js').Actor} Actor */
/** @typedef {import('../../database/types.js').EventData} EventData */

// The ONLY place that changes tickets.status (ADR-005, ADR-029). test/tickets.guard.test.js fails if any other
// file does. STEPS is what each function does; test/ticket-state.test.js checks every step against the table.
export const STEPS = Object.freeze({
  markPaid: { from: ['UNPAID'], to: 'PAID_UNASSIGNED' },
  cancel: { from: ['UNPAID'], to: 'CANCELLED' },
  assign: { from: ['PAID_UNASSIGNED'], to: 'ASSIGNED' },
  start: { from: ['ASSIGNED'], to: 'IN_PROGRESS' },
  complete: { from: ['IN_PROGRESS'], to: 'COMPLETED' },
  // An admin gives an open ticket to another employee (T4.8). From IN_PROGRESS the status really changes (back to
  // ASSIGNED, so the new person starts it knowingly). From ASSIGNED it stays ASSIGNED: that is not a transition, so it
  // is listed apart in `keeps` (ticket-state.test.js checks both lists).
  reassign: { from: ['IN_PROGRESS'], keeps: ['ASSIGNED'], to: 'ASSIGNED' },
  markTimedOut: { from: ['PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS'], to: 'TIMED_OUT' },
  markRefundPending: { from: ['TIMED_OUT'], to: 'REFUND_PENDING' },
  markRefunded: { from: ['REFUND_PENDING', 'REFUND_FAILED'], to: 'REFUNDED' },
  markRefundFailed: { from: ['REFUND_PENDING'], to: 'REFUND_FAILED' },
  retryRefund: { from: ['REFUND_FAILED'], to: 'REFUND_PENDING' },
});

/** @type {Actor} */
const SYSTEM = Object.freeze({ type: 'SYSTEM', id: null });

/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {string} type
 * @param {Actor} actor
 * @param {EventData} [data]
 */
function addEvent(db, ticketId, type, actor, data) {
  return db.$executeRaw`
    INSERT INTO ticket_events (ticket_id, type, actor_type, actor_id, data)
    VALUES (${ticketId}, ${type}, ${actor.type}, ${actor.id ?? null}, ${JSON.stringify(data ?? {})}::jsonb)
  `;
}

// `moved` is the row count of the conditional UPDATE: 1 = this call moved the ticket, 0 = someone else did, or the
// ticket was not in the expected state. Only a real move writes an event.
/**
 * @param {Db} db
 * @param {number} moved
 * @param {number} ticketId
 * @param {string} type
 * @param {Actor} actor
 * @param {EventData} [data]
 * @returns {Promise<boolean>}
 */
async function recorded(db, moved, ticketId, type, actor, data) {
  if (moved !== 1) return false;
  await addEvent(db, ticketId, type, actor, data);
  return true;
}

// UNPAID -> PAID_UNASSIGNED. Database clock: the 24 hours start NOW (ADR-007).
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {EventData} [data]
 * @param {Actor} [actor]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function markPaid(db, ticketId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets
    SET status = ${STEPS.markPaid.to}::"TicketStatus", paid_at = now(), due_at = now() + interval '24 hours'
    WHERE id = ${ticketId} AND status = ${STEPS.markPaid.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'payment_confirmed', actor, data);
}

// UNPAID -> CANCELLED (a payment that cannot pay the ticket). The expiry job cancels in batches (see below).
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {EventData} [data]
 * @param {Actor} [actor]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function cancel(db, ticketId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.cancel.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.cancel.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'ticket_cancelled', actor, data);
}

// PAID_UNASSIGNED -> ASSIGNED. The caller (T4.4) already chose the employee under the branch lock.
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {number} employeeId
 * @param {EventData} [data]
 * @param {Actor} [actor]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function assign(db, ticketId, employeeId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets
    SET status = ${STEPS.assign.to}::"TicketStatus", employee_id = ${employeeId}, assigned_at = now()
    WHERE id = ${ticketId} AND status = ${STEPS.assign.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'assigned', { ...actor, id: actor.id ?? employeeId }, data);
}

// ASSIGNED -> IN_PROGRESS. Only the owner, and only before the deadline.
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {number} employeeId the owner; nobody else may move it
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function start(db, ticketId, employeeId) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.start.to}::"TicketStatus", started_at = now()
    WHERE id = ${ticketId}
      AND employee_id = ${employeeId}
      AND status = ${STEPS.start.from[0]}::"TicketStatus"
      AND due_at > now()
  `;
  return recorded(db, moved, ticketId, 'started', { type: 'EMPLOYEE', id: employeeId }, {});
}

// IN_PROGRESS -> COMPLETED. Only the owner, and only before the deadline: after it, the sweeper wins (ADR-007).
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {number} employeeId the owner; nobody else may move it
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function complete(db, ticketId, employeeId) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.complete.to}::"TicketStatus", completed_at = now()
    WHERE id = ${ticketId}
      AND employee_id = ${employeeId}
      AND status = ${STEPS.complete.from[0]}::"TicketStatus"
      AND due_at > now()
  `;
  return recorded(db, moved, ticketId, 'completed', { type: 'EMPLOYEE', id: employeeId }, {});
}

// Open ticket -> another employee, deadline untouched (ADR-037). Conditional on the status, on the CURRENT owner (the one
// the admin saw: a second admin acting on a stale screen gets false) and on `due_at > now()`: after the deadline the
// sweeper owns the ticket. `started_at` is cleared because the new employee has not started. `due_at` is never written.
// The caller holds the branch lock and the row locks (reassign.service.js); this statement is the last guard.
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {number} fromEmployeeId the owner the admin saw
 * @param {number} toEmployeeId
 * @param {Actor} actor
 * @param {EventData} [data]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function reassign(db, ticketId, fromEmployeeId, toEmployeeId, actor, data) {
  const [a] = STEPS.reassign.from;
  const [b] = STEPS.reassign.keeps;
  const moved = await db.$executeRaw`
    UPDATE tickets
    SET status = ${STEPS.reassign.to}::"TicketStatus", employee_id = ${toEmployeeId}, assigned_at = now(), started_at = NULL
    WHERE id = ${ticketId}
      AND employee_id = ${fromEmployeeId}
      AND (status = ${a}::"TicketStatus" OR status = ${b}::"TicketStatus")
      AND due_at > now()
  `;
  return recorded(db, moved, ticketId, 'reassigned', actor, data);
}

// Any open state -> TIMED_OUT, only when the deadline has passed. `data` carries the employee id and name, or
// { unassigned: true } (the note the client asked for).
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {EventData} [data]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function markTimedOut(db, ticketId, data) {
  const [a, b, c] = STEPS.markTimedOut.from;
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markTimedOut.to}::"TicketStatus", timed_out_at = now()
    WHERE id = ${ticketId}
      AND (status = ${a}::"TicketStatus" OR status = ${b}::"TicketStatus" OR status = ${c}::"TicketStatus")
      AND due_at <= now()
  `;
  return recorded(db, moved, ticketId, 'timed_out', SYSTEM, data);
}

/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {EventData} [data]
 * @param {Actor} [actor]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function markRefundPending(db, ticketId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markRefundPending.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.markRefundPending.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'refund_requested', actor, data);
}

/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {EventData} [data]
 * @param {Actor} [actor]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function markRefunded(db, ticketId, data, actor = SYSTEM) {
  const [a, b] = STEPS.markRefunded.from;
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markRefunded.to}::"TicketStatus"
    WHERE id = ${ticketId} AND (status = ${a}::"TicketStatus" OR status = ${b}::"TicketStatus")
  `;
  return recorded(db, moved, ticketId, 'refunded', actor, data);
}

/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {EventData} [data]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function markRefundFailed(db, ticketId, data) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markRefundFailed.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.markRefundFailed.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'refund_failed', SYSTEM, data);
}

// ---- not a status change ------------------------------------------------------------------------------------------
// The ticket stays COMPLETED, so this is not in STEPS (that table lists transitions only; ticket-state.test.js walks
// it). It lives here because this file is the only one allowed to write the tickets table (tickets.guard.test.js).

// Records that the customer was told on WhatsApp (ADR-012, T5.2, ADR-039). Trust-based: the system cannot see the
// message. Only once per ticket: `notified_at IS NULL` makes a second call (a double click, a second tab, a concurrent
// request) move nothing, and the caller then reads the first notification. `ownerId` limits it to the employee who
// holds (and therefore completed) the ticket; admins pass null. The event carries no customer data.
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {Actor} actor
 * @param {{ ownerId?: number | null }} [options] ownerId: only this employee may mark it; null for an admin
 * @returns {Promise<boolean>} true when this call marked it
 */
export async function markNotified(db, ticketId, actor, { ownerId = null } = {}) {
  const moved =
    ownerId === null
      ? await db.$executeRaw`
          UPDATE tickets SET notified_at = now(), notified_by_id = ${actor.id}
          WHERE id = ${ticketId} AND status = 'COMPLETED'::"TicketStatus" AND notified_at IS NULL
        `
      : await db.$executeRaw`
          UPDATE tickets SET notified_at = now(), notified_by_id = ${actor.id}
          WHERE id = ${ticketId}
            AND employee_id = ${ownerId}
            AND status = 'COMPLETED'::"TicketStatus"
            AND notified_at IS NULL
        `;
  return recorded(db, moved, ticketId, 'client_notified', actor, {});
}

// An admin retries a failed refund (T4.10).
/**
 * @param {Db} db
 * @param {number} ticketId
 * @param {Actor} actor
 * @param {EventData} [data]
 * @returns {Promise<boolean>} true when this call moved the ticket
 */
export async function retryRefund(db, ticketId, actor, data) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.retryRefund.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.retryRefund.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'refund_retried', actor, data);
}

// Review S3 (ADR-042): removes the customer's personal data from closed tickets created more than `months` ago, at
// most `limit` tickets per call. NOT a status change: the status, the money and the times stay (accounts, reports). What goes:
// name, phone, email, the answers (the field labels stay, they are the admin's text), and the idempotency key and
// fingerprint (the fingerprint is a hash of the phone and answers, guessable for a known phone). One statement: the
// tickets and their 'customer_data_removed' events are written together, or not at all. SKIP LOCKED: two instances
// never wait on each other. Returns how many tickets were anonymized.
/**
 * @param {Db} db
 * @param {{ months: number, limit: number }} options
 * @returns {Promise<number>} how many tickets were anonymized
 */
export async function anonymizeClosed(db, { months, limit }) {
  // The batch is picked ONCE, in a MATERIALIZED CTE. `WHERE id IN (SELECT ... LIMIT n FOR UPDATE SKIP LOCKED)` may be
  // run more than once by the planner, and each run skips the rows the last one locked: more than `limit` rows moved
  // (caught by retention.int.test.js "bounded batches": 3 rows for a limit of 2). A CTE that locks rows is never inlined
  // by Postgres, so the CTE is the fix; MATERIALIZED only says it out loud.
  return db.$executeRaw`
    WITH batch AS MATERIALIZED (
      SELECT id FROM tickets
      WHERE anonymized_at IS NULL
        AND status IN ('COMPLETED', 'REFUNDED', 'CANCELLED')
        AND created_at < now() - make_interval(months => ${months}::int)
      ORDER BY created_at
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED
    ),
    done AS (
      UPDATE tickets
      SET customer_name = '',
          customer_phone = '',
          customer_email = '',
          details = jsonb_build_object(
            'fields', COALESCE(details -> 'fields', '[]'::jsonb),
            'values', '{}'::jsonb
          ),
          idempotency_key = NULL,
          request_fingerprint = NULL,
          anonymized_at = now()
      WHERE id IN (SELECT id FROM batch)
        AND anonymized_at IS NULL
        AND status IN ('COMPLETED', 'REFUNDED', 'CANCELLED')
      RETURNING id
    )
    INSERT INTO ticket_events (ticket_id, type, actor_type, actor_id, data)
    SELECT id, 'customer_data_removed', 'SYSTEM', NULL, '{}'::jsonb FROM done
  `;
}

// T8.4, ADR-055: the same removal as anonymizeClosed, early, for the given tickets on a customer's request. Only closed
// tickets change (the caller has already refused open ones; the status check stays as a second guard). The event names
// the admin who ran it. Returns how many tickets were anonymized.
/**
 * @param {Db} db
 * @param {{ ids: number[], actorId: number }} options
 * @returns {Promise<number>}
 */
export function anonymizeOnRequest(db, { ids, actorId }) {
  return db.$executeRaw`
    WITH done AS (
      UPDATE tickets
      SET customer_name = '',
          customer_phone = '',
          customer_email = '',
          details = jsonb_build_object(
            'fields', COALESCE(details -> 'fields', '[]'::jsonb),
            'values', '{}'::jsonb
          ),
          idempotency_key = NULL,
          request_fingerprint = NULL,
          anonymized_at = now()
      WHERE id = ANY(${ids}) AND anonymized_at IS NULL
        AND status IN ('COMPLETED', 'REFUNDED', 'CANCELLED')
      RETURNING id
    )
    INSERT INTO ticket_events (ticket_id, type, actor_type, actor_id, data)
    SELECT id, 'customer_data_removed', 'EMPLOYEE', ${actorId}, '{"reason": "customer_request"}'::jsonb FROM done
  `;
}
