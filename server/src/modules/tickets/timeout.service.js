import { runInTransaction } from '../../database/prisma.js';
import { logger } from '../../shared/logger.js';
import { setLockTimeout } from './assignment.repository.js';
import { requestAssignment } from './assignment.trigger.js';
import * as tickets from './tickets.repository.js';
import { SWEEP_BATCH_SIZE, SWEEP_MAX_BATCHES_PER_RUN } from './timeout.policy.js';
import * as repo from './timeout.repository.js';

// ONE ticket, ONE transaction (ADR-033): a ticket that fails rolls back alone and cannot stop the others.
// Inside: lock the ticket, TIMED_OUT (with the note the client asked for), refund row, REFUND_PENDING, email.
// Returns { timedOut, branchId, freedCapacity }. A lock timeout or database error THROWS (the caller logs it).
export function timeOutTicket(ticketId) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx);

    const ticket = await repo.lockExpiredTicket(ticketId, tx);
    if (!ticket) return { timedOut: false }; // paid, completed, or locked by someone else: not our turn

    const payment = await repo.findPaidPayment(ticket.id, tx);

    // FR-09: the note names the employee (id and name at THIS moment), or says "unassigned".
    const note =
      ticket.employeeId === null
        ? { unassigned: true }
        : { employeeId: ticket.employeeId, employeeName: ticket.employeeName };

    // Conditional update inside the repository (status and deadline are checked again by the UPDATE).
    const moved = await tickets.markTimedOut(tx, ticket.id, {
      ...note,
      ...(payment ? {} : { noPaidPayment: true }),
    });
    if (!moved) return { timedOut: false };

    const result = {
      timedOut: true,
      branchId: ticket.branchId,
      freedCapacity: ticket.employeeId !== null,
    };

    if (!payment) {
      // Should be impossible (a paid status always has a PAID payment). Do not invent a refund and do not
      // roll back: the deadline really passed. The ticket stays TIMED_OUT for a human (T4.10 admin queue).
      logger.error(
        { event: 'timeout_without_payment', ticketId: ticket.id },
        'timed-out ticket has no PAID payment',
      );
      return result;
    }

    await repo.insertRefund(payment.id, payment.amountHalalas, tx);
    await tickets.markRefundPending(tx, ticket.id, {
      paymentId: payment.id,
      amountHalalas: payment.amountHalalas,
    });
    await repo.queueTimedOutEmail(ticket, tx);
    return result;
  });
}

// The job: find expired tickets, time them out one by one, then let freed employees receive waiting tickets.
export async function sweepExpiredTickets() {
  let total = 0;
  const branchesToAssign = new Set();

  for (let round = 0; round < SWEEP_MAX_BATCHES_PER_RUN; round += 1) {
    const ids = await repo.listExpiredTicketIds(SWEEP_BATCH_SIZE);
    if (ids.length === 0) break;

    let progressed = 0;
    for (const { id } of ids) {
      try {
        const result = await timeOutTicket(id);
        if (!result.timedOut) continue;
        progressed += 1;
        total += 1;
        if (result.freedCapacity) branchesToAssign.add(result.branchId);
      } catch (err) {
        logger.error(
          { err, ticketId: id, event: 'timeout_failed' },
          'could not time out a ticket; next run retries',
        );
      }
    }

    // Nothing moved (all locked or all failing): stop instead of spinning on the same rows.
    if (progressed === 0 || ids.length < SWEEP_BATCH_SIZE) break;
  }

  // AFTER the commits. An employee who just lost an expired ticket has free capacity again.
  for (const branchId of branchesToAssign) await requestAssignment(branchId); // never throws

  if (total > 0) logger.info({ timedOut: total }, 'tickets timed out');
  return total;
}
