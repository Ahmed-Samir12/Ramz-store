import { prisma } from '../../database/prisma.js';

// The ONLY place that changes tickets.status (ADR-005, ADR-029). test/tickets.guard.test.js fails if any other
// file does. STEPS is what each function does; test/ticket-state.test.js checks every step against the table.
export const STEPS = Object.freeze({
  markPaid: { from: ['UNPAID'], to: 'PAID_UNASSIGNED' },
  cancel: { from: ['UNPAID'], to: 'CANCELLED' },
  assign: { from: ['PAID_UNASSIGNED'], to: 'ASSIGNED' },
  start: { from: ['ASSIGNED'], to: 'IN_PROGRESS' },
  complete: { from: ['IN_PROGRESS'], to: 'COMPLETED' },
  markTimedOut: { from: ['PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS'], to: 'TIMED_OUT' },
  markRefundPending: { from: ['TIMED_OUT'], to: 'REFUND_PENDING' },
  markRefunded: { from: ['REFUND_PENDING', 'REFUND_FAILED'], to: 'REFUNDED' },
  markRefundFailed: { from: ['REFUND_PENDING'], to: 'REFUND_FAILED' },
  retryRefund: { from: ['REFUND_FAILED'], to: 'REFUND_PENDING' },
});

const SYSTEM = Object.freeze({ type: 'SYSTEM', id: null });

function addEvent(db, ticketId, type, actor, data) {
  return db.$executeRaw`
    INSERT INTO ticket_events (ticket_id, type, actor_type, actor_id, data)
    VALUES (${ticketId}, ${type}, ${actor.type}, ${actor.id ?? null}, ${JSON.stringify(data ?? {})}::jsonb)
  `;
}

// `moved` is the row count of the conditional UPDATE: 1 = this call moved the ticket, 0 = someone else did, or the
// ticket was not in the expected state. Only a real move writes an event.
async function recorded(db, moved, ticketId, type, actor, data) {
  if (moved !== 1) return false;
  await addEvent(db, ticketId, type, actor, data);
  return true;
}

// UNPAID -> PAID_UNASSIGNED. Database clock: the 24 hours start NOW (ADR-007).
export async function markPaid(db, ticketId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets
    SET status = ${STEPS.markPaid.to}::"TicketStatus", paid_at = now(), due_at = now() + interval '24 hours'
    WHERE id = ${ticketId} AND status = ${STEPS.markPaid.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'payment_confirmed', actor, data);
}

// UNPAID -> CANCELLED (a payment that cannot pay the ticket). The expiry job cancels in batches (see below).
export async function cancel(db, ticketId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.cancel.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.cancel.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'ticket_cancelled', actor, data);
}

// PAID_UNASSIGNED -> ASSIGNED. The caller (T4.4) already chose the employee under the branch lock.
export async function assign(db, ticketId, employeeId, data, actor = SYSTEM) {
  const moved = await db.$executeRaw`
    UPDATE tickets
    SET status = ${STEPS.assign.to}::"TicketStatus", employee_id = ${employeeId}, assigned_at = now()
    WHERE id = ${ticketId} AND status = ${STEPS.assign.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'assigned', { ...actor, id: actor.id ?? employeeId }, data);
}

// ASSIGNED -> IN_PROGRESS. Only the owner, and only before the deadline.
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

// Any open state -> TIMED_OUT, only when the deadline has passed. `data` carries the employee id and name, or
// { unassigned: true } (the note the client asked for).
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

export async function markRefundPending(db, ticketId, data) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markRefundPending.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.markRefundPending.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'refund_requested', SYSTEM, data);
}

export async function markRefunded(db, ticketId, data, actor = SYSTEM) {
  const [a, b] = STEPS.markRefunded.from;
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markRefunded.to}::"TicketStatus"
    WHERE id = ${ticketId} AND (status = ${a}::"TicketStatus" OR status = ${b}::"TicketStatus")
  `;
  return recorded(db, moved, ticketId, 'refunded', actor, data);
}

export async function markRefundFailed(db, ticketId, data) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.markRefundFailed.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.markRefundFailed.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'refund_failed', SYSTEM, data);
}

// An admin retries a failed refund (T4.10).
export async function retryRefund(db, ticketId, actor, data) {
  const moved = await db.$executeRaw`
    UPDATE tickets SET status = ${STEPS.retryRefund.to}::"TicketStatus"
    WHERE id = ${ticketId} AND status = ${STEPS.retryRefund.from[0]}::"TicketStatus"
  `;
  return recorded(db, moved, ticketId, 'refund_retried', actor, data);
}

export { prisma as _client }; // not for use: lets tests check the module loads without a transaction
