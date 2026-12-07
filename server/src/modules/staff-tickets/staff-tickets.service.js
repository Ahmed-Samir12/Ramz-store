import { runInTransaction } from '../../database/prisma.js';
import { AppError, NotFoundError } from '../../shared/errors.js';
import { recordAudit } from '../../shared/audit.js';
import { buildWhatsAppLink, completedMessage } from '../../shared/whatsapp.js';
import { setLockTimeout } from '../tickets/assignment.repository.js';
import { NOTIFY_LATE_MINUTES } from '../tickets/notification.policy.js';
import { markNotified } from '../tickets/notification.service.js';
import { requestAssignment } from '../tickets/assignment.trigger.js';
import * as tickets from '../tickets/tickets.repository.js';
import { COMPLETED_VISIBLE_HOURS, LIST_LIMIT } from './staff-tickets.policy.js';
import * as repo from './staff-tickets.repository.js';

// T4.6 and T4.7 (ADR-036). The employee id is ALWAYS the logged-in employee's (from the session, never the request).
// Ownership, status and the deadline are decided by the database: start and complete are conditional UPDATEs in
// tickets.repository.js, and every read here filters on employee_id.

const iso = (date) => (date ? new Date(date).toISOString() : null);

// "Not mine" and "does not exist" are the same answer.
const notFound = () => new NotFoundError();

function conflict(code, status) {
  return new AppError('The ticket cannot be changed now', {
    status: 409,
    code,
    expose: true,
    details: { status },
  });
}

// ---- reads --------------------------------------------------------------------------------------------------------

export async function listMyTickets(employeeId) {
  const [rows, now] = await Promise.all([
    repo.listMine(employeeId, {
      completedHours: COMPLETED_VISIBLE_HOURS,
      lateMinutes: NOTIFY_LATE_MINUTES,
      limit: LIST_LIMIT,
    }),
    repo.dbNow(),
  ]);
  return {
    serverNow: iso(now),
    tickets: rows.map((row) => ({
      publicCode: row.publicCode,
      status: row.status,
      serviceName: row.serviceName,
      dueAt: iso(row.dueAt),
      assignedAt: iso(row.assignedAt),
      startedAt: iso(row.startedAt),
      completedAt: iso(row.completedAt),
      notifiedAt: iso(row.notifiedAt),
      notifyLate: row.notifyLate === true,
    })),
  };
}

// The answers the customer gave, labelled from the form as it was WHEN THEY BOOKED (the snapshot in `details`), so a
// later edit of the service form cannot relabel an old ticket. Plain values only: React escapes them.
function answersOf(details) {
  const fields = Array.isArray(details?.fields) ? details.fields : [];
  const values = details?.values && typeof details.values === 'object' ? details.values : {};
  const plain = (value) => (['string', 'number', 'boolean'].includes(typeof value) ? value : null);

  return fields
    .filter((field) => field && typeof field.name === 'string')
    .map((field) => ({
      name: field.name,
      label: String(field.label ?? field.name),
      type: String(field.type ?? 'text'),
      value: plain(values[field.name]),
    }));
}

// One of my tickets. The customer's phone appears ONLY once the ticket is completed (the employee needs it for the
// WhatsApp message), and showing it writes an audit row in the same transaction: no phone without a trace.
export async function getMyTicket(employeeId, publicCode) {
  const result = await runInTransaction(async (tx) => {
    const row = await repo.readMine(employeeId, publicCode, tx);
    if (!row) return null;
    if (row.customerPhone) {
      await recordAudit(tx, {
        actorId: employeeId,
        action: 'ticket.contact_viewed',
        targetType: 'ticket',
        targetId: row.id,
      });
    }
    return { row, now: await repo.dbNow(tx) };
  });
  if (!result) throw notFound();

  const { row, now } = result;
  const whatsappUrl = row.customerPhone
    ? buildWhatsAppLink({
        phone: row.customerPhone,
        message: completedMessage({
          customerName: row.customerName,
          serviceName: row.serviceName,
          publicCode: row.publicCode,
          branchName: row.branchName,
        }),
      })
    : null;

  return {
    serverNow: iso(now),
    ticket: {
      publicCode: row.publicCode,
      status: row.status,
      serviceName: row.serviceName,
      branchName: row.branchName,
      customerName: row.customerName,
      customerPhone: row.customerPhone ?? null,
      whatsappUrl,
      answers: answersOf(row.details),
      paidAt: iso(row.paidAt),
      dueAt: iso(row.dueAt),
      assignedAt: iso(row.assignedAt),
      startedAt: iso(row.startedAt),
      completedAt: iso(row.completedAt),
      notifiedAt: iso(row.notifiedAt),
      notifiedBy: row.notifiedById ? { id: row.notifiedById, name: row.notifiedByName } : null,
    },
  };
}

// ---- actions ------------------------------------------------------------------------------------------------------

// Runs one repository step (tickets.start or tickets.complete) for MY ticket. The step is a conditional UPDATE that
// checks owner, status and `due_at > now()` itself; `false` means it did not apply, and this function says why.
async function act(employeeId, publicCode, step) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx); // a stuck row lock must not hold a connection of the pool

    const mine = await repo.findMine(employeeId, publicCode, tx);
    if (!mine) throw notFound();

    if (await step(tx, mine.id, employeeId)) return { moved: true, branchId: mine.branchId };

    const state = await repo.readState(mine.id, employeeId, tx);
    if (!state?.mine) throw notFound(); // moved to someone else between the two statements
    const open = state.status === 'ASSIGNED' || state.status === 'IN_PROGRESS';
    throw conflict(
      open && state.pastDue ? 'TICKET_DEADLINE_PASSED' : 'TICKET_STATE_CHANGED',
      state.status,
    );
  });
}

// ASSIGNED -> IN_PROGRESS.
export async function startTicket(employeeId, publicCode) {
  await act(employeeId, publicCode, tickets.start);
  return { publicCode, status: 'IN_PROGRESS' };
}

// IN_PROGRESS -> COMPLETED. The employee now has free capacity: ask for assignment AFTER the commit, not awaited
// (it never rejects, and the answer must not wait for a backlog). This finishes T4.5 "drain on complete".
export async function completeTicket(employeeId, publicCode) {
  const { branchId } = await act(employeeId, publicCode, tickets.complete);
  requestAssignment(branchId);
  return { publicCode, status: 'COMPLETED' };
}

// COMPLETED, not yet notified -> notified (T5.2, ADR-039). Only the employee who holds the ticket: the code is resolved
// with the owner filter, and the UPDATE checks the owner again. Idempotent: a second call returns the first answer.
export async function markMyTicketNotified(employeeId, publicCode) {
  const mine = await repo.findMine(employeeId, publicCode);
  if (!mine) throw notFound();
  return markNotified({
    ticketId: mine.id,
    actor: { type: 'EMPLOYEE', id: employeeId },
    ownerId: employeeId,
  });
}
