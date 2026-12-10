import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import { setLockTimeout } from '../tickets/assignment.repository.js';
import * as tickets from '../tickets/tickets.repository.js';
import * as timeout from '../tickets/timeout.repository.js';
import { QUEUE_LIMIT } from './refunds.policy.js';
import * as repo from './refunds.repository.js';

// The admin side of T4.10 (ADR-035). Both actions run in ONE transaction, in the lock order of the worker
// (ticket -> payment -> refund), with the audit row. Neither calls Moyasar: they only put work back in front of the
// refund worker, which fetches the payment first (ADR-034). That is why a retry is safe even when the money was
// already returned by hand in the Moyasar dashboard: the worker sees it and records it instead of paying twice.

const iso = (date) => (date ? new Date(date).toISOString() : null);
const admin = (actorId) => ({ type: 'ADMIN', id: actorId });

const conflict = (code) =>
  new ConflictError('The refund queue item changed or cannot be used', code);

// Two groups, no customer data. `canQueue` tells the page which timed-out tickets the second action can repair.
export async function getQueue() {
  const [failed, timedOut] = await Promise.all([
    repo.listFailedRefunds(QUEUE_LIMIT),
    repo.listTimedOutWithoutRefund(QUEUE_LIMIT),
  ]);

  return {
    failedRefunds: failed.map((row) => ({
      refundId: row.refundId,
      ticketId: row.ticketId,
      ticketCode: row.ticketCode,
      ticketStatus: row.ticketStatus,
      serviceName: row.serviceName,
      branchName: row.branchName,
      amountHalalas: row.amountHalalas, // null only on rows created before ADR-028
      attempts: row.attempts,
      lastErrorCode: row.lastErrorCode,
      createdAt: iso(row.createdAt),
      timedOutAt: iso(row.timedOutAt),
    })),
    timedOutWithoutRefund: timedOut.map((row) => ({
      ticketId: row.ticketId,
      ticketCode: row.ticketCode,
      serviceName: row.serviceName,
      branchName: row.branchName,
      priceHalalas: row.priceHalalas,
      timedOutAt: iso(row.timedOutAt),
      canQueue: row.paidAmountHalalas !== null,
    })),
  };
}

// FAILED refund -> PENDING with attempts 0. If its ticket is REFUND_FAILED the ticket goes back to REFUND_PENDING
// through the single writer; a ticket in any other state (a duplicate charge, a late payment) stays where it is and
// only gets the event. Returns { refundId, ticketId }.
export function retryRefund(actorId, refundId) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx);

    const ticket = await repo.lockTicketOfRefund(refundId, tx);
    if (!ticket) throw new NotFoundError();
    const refund = await repo.lockRefund(refundId, tx);
    if (refund?.status !== 'FAILED') throw conflict('REFUND_NOT_FAILED');

    const data = { refundId, paymentId: refund.paymentId, amountHalalas: refund.amountHalalas };

    if (ticket.status === 'REFUND_FAILED') {
      if (!(await tickets.retryRefund(tx, ticket.id, admin(actorId), data))) {
        throw conflict('TICKET_CHANGED');
      }
    } else {
      await repo.addEvent(ticket.id, 'refund_retried', data, tx, admin(actorId));
    }

    if ((await repo.resetRefund(refundId, tx)) !== 1) throw conflict('REFUND_NOT_FAILED');
    await recordAudit(tx, {
      actorId,
      action: 'refund.retry',
      targetType: 'refund',
      targetId: refundId,
    });
    return { refundId, ticketId: ticket.id };
  });
}

// TIMED_OUT ticket without a refund row, but with a PAID payment: create the row (the amount actually charged) and
// move the ticket to REFUND_PENDING, exactly what the sweeper does in its last two steps. Without a PAID payment
// there is nothing the system may refund: a person must look at Moyasar (409 NO_PAID_PAYMENT).
export function queueRefund(actorId, ticketId) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx);

    const ticket = await repo.lockTicket(ticketId, tx);
    if (!ticket) throw new NotFoundError();
    if (ticket.status !== 'TIMED_OUT') throw conflict('TICKET_NOT_TIMED_OUT');

    const payment = await timeout.findPaidPayment(ticket.id, tx);
    if (!payment) throw conflict('NO_PAID_PAYMENT');

    await timeout.insertRefund(payment.id, payment.amountHalalas, tx);
    const moved = await tickets.markRefundPending(
      tx,
      ticket.id,
      { paymentId: payment.id, amountHalalas: payment.amountHalalas },
      admin(actorId),
    );
    if (!moved) throw conflict('TICKET_CHANGED');

    await recordAudit(tx, {
      actorId,
      action: 'refund.queue',
      targetType: 'ticket',
      targetId: ticket.id,
    });
    return { ticketId: ticket.id };
  });
}

// ADR-059: an admin closes a FAILED refund by hand: the money was returned outside the system (bank transfer, the
// Moyasar dashboard), or a test payment that Moyasar never had. Never calls Moyasar. Same lock order as the worker
// (ticket -> refund). The refund becomes MANUAL with who, when and the note; a REFUND_FAILED ticket becomes REFUNDED
// through the single writer (the 'refunded' event carries refundId, so statistics count the money as returned);
// a ticket in another state (a duplicate charge) stays where it is and gets an event. No email is sent: the admin
// who returned the money by hand tells the customer. Returns { refundId, ticketId }.
export function closeRefund(actorId, refundId, note) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx);

    const ticket = await repo.lockTicketOfRefund(refundId, tx);
    if (!ticket) throw new NotFoundError();
    const refund = await repo.lockRefund(refundId, tx);
    if (refund?.status !== 'FAILED') throw conflict('REFUND_NOT_FAILED');

    const data = {
      refundId,
      paymentId: refund.paymentId,
      amountHalalas: refund.amountHalalas,
      byHand: true,
    };

    if (ticket.status === 'REFUND_FAILED') {
      if (!(await tickets.markRefunded(tx, ticket.id, data, admin(actorId)))) {
        throw conflict('TICKET_CHANGED');
      }
    } else {
      await repo.addEvent(ticket.id, 'refund_closed_by_hand', data, tx, admin(actorId));
    }

    if ((await repo.closeRefundByHand(refundId, actorId, note, tx)) !== 1) {
      throw conflict('REFUND_NOT_FAILED');
    }
    await recordAudit(tx, {
      actorId,
      action: 'refund.close_by_hand',
      targetType: 'refund',
      targetId: refundId,
    });
    return { refundId, ticketId: ticket.id };
  });
}
