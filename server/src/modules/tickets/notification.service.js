import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { AppError, NotFoundError } from '../../shared/errors.js';
import { buildWhatsAppLink, completedMessage } from '../../shared/whatsapp.js';
import { setLockTimeout } from './assignment.repository.js';
import * as repo from './notification.repository.js';
import * as tickets from './tickets.repository.js';

// T5.2 (ADR-012, ADR-039): "the customer was notified on WhatsApp". Used by the employee route (only the employee who
// holds the completed ticket) and the admin route (any completed ticket). The actor is always the logged-in staff
// member, never something from the request.

const iso = (date) => (date ? new Date(date).toISOString() : null);

function notCompleted(status) {
  return new AppError('Only a completed ticket can be marked as notified', {
    status: 409,
    code: 'TICKET_NOT_COMPLETED',
    expose: true,
    details: { status },
  });
}

function view(row, moved) {
  return {
    publicCode: row.publicCode,
    notifiedAt: iso(row.notifiedAt),
    notifiedBy: { id: row.notifiedById, name: row.notifiedByName },
    alreadyNotified: !moved,
  };
}

// Marks the ticket notified, or returns the FIRST notification when it already was (idempotent: a double click or two
// concurrent requests give one event and the same answer). One transaction:
//   1. the conditional UPDATE in tickets.repository.js (status COMPLETED, not yet notified, owner when given). Two
//      concurrent calls queue on the row lock; the second re-checks `notified_at IS NULL` after the first commits and
//      moves nothing;
//   2. a read of the current row (in READ COMMITTED a new statement sees the winner's commit) that says why when
//      nothing moved.
// `ownerId` null means an admin; the admin path also writes an audit row.
export async function markNotified({ ticketId, actor, ownerId = null }) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx); // a stuck row lock must not hold a connection of the pool

    const moved = await tickets.markNotified(tx, ticketId, actor, { ownerId });
    const row = await repo.readNotification(ticketId, tx);
    // Not mine (or reassigned away before completion) is the same answer as unknown: codes cannot be probed.
    if (!row || (ownerId !== null && row.employeeId !== ownerId)) throw new NotFoundError();
    if (row.status !== 'COMPLETED') throw notCompleted(row.status);

    if (moved && actor.type === 'ADMIN') {
      await recordAudit(tx, {
        actorId: actor.id,
        action: 'ticket.notified_marked',
        targetType: 'ticket',
        targetId: ticketId,
      });
    }
    return view(row, moved);
  });
}

// An admin opens the customer's contact of a completed ticket to send the WhatsApp message themselves (product
// decision 2). Same rule as for employees (ADR-036): the phone only for COMPLETED, and every view writes
// `ticket.contact_viewed` in the same transaction.
export async function contactForAdmin(adminId, ticketId) {
  return runInTransaction(async (tx) => {
    const row = await repo.readContactForAdmin(ticketId, tx);
    if (!row) throw new NotFoundError();
    if (row.status !== 'COMPLETED') throw notCompleted(row.status);

    await recordAudit(tx, {
      actorId: adminId,
      action: 'ticket.contact_viewed',
      targetType: 'ticket',
      targetId: ticketId,
    });

    return {
      ticketId: row.id,
      publicCode: row.publicCode,
      serviceName: row.serviceName,
      branchName: row.branchName,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      whatsappUrl: buildWhatsAppLink({
        phone: row.customerPhone,
        message: completedMessage(row),
      }),
      completedAt: iso(row.completedAt),
      notifiedAt: iso(row.notifiedAt),
      notifiedBy: row.notifiedById ? { id: row.notifiedById, name: row.notifiedByName } : null,
    };
  });
}
