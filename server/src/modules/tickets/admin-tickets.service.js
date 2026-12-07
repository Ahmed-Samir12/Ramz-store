import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { AppError, NotFoundError } from '../../shared/errors.js';
import * as admin from './admin-tickets.repository.js';
import { LIST_LIMIT } from './admin-tickets.policy.js';
import * as assignment from './assignment.repository.js';
import { requestAssignment } from './assignment.trigger.js';
import * as tickets from './tickets.repository.js';

// T4.8 (ADR-037): what an admin sees of open tickets, and moving one to another employee. The actor is ALWAYS the
// logged-in admin (req.staff.id), never something from the request.

const iso = (date) => (date ? new Date(date).toISOString() : null);

function conflict(code, extra = {}) {
  return new AppError('The ticket cannot be reassigned', {
    status: 409,
    code,
    expose: true,
    details: extra,
  });
}

export async function listOpenTickets() {
  const [rows, now] = await Promise.all([admin.listOpen(LIST_LIMIT), admin.dbNow()]);
  return {
    serverNow: iso(now),
    tickets: rows.map((row) => ({
      ticketId: row.ticketId,
      publicCode: row.publicCode,
      status: row.status,
      serviceName: row.serviceName,
      branchId: row.branchId,
      branchName: row.branchName,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      dueAt: iso(row.dueAt),
      assignedAt: iso(row.assignedAt),
      emailProblem: row.emailProblem ?? null, // BOUNCED | COMPLAINED | null (T5.6)
    })),
  };
}

// Gives an open ticket (ASSIGNED or IN_PROGRESS) to another employee of the SAME branch. One transaction, in the lock
// order of the whole system (ADR-031): advisory branch lock -> branch FOR SHARE -> ticket -> target employee.
//   - the deadline is never moved (the UPDATE does not write due_at) and a ticket past it is refused: the sweeper owns it;
//   - an IN_PROGRESS ticket goes back to ASSIGNED, so the new person starts it knowingly;
//   - a target that is already at capacity is ALLOWED and the answer says so (`targetOverCapacity`): an admin may know better
//     than the limit, and automatic assignment still respects it;
//   - the old owner has free capacity now, so assignment is requested for the branch after the commit.
export async function reassignTicket(actorId, ticketId, input) {
  const result = await runInTransaction(async (tx) => {
    await assignment.setLockTimeout(tx);

    const head = await admin.readBranchOf(ticketId, tx);
    if (!head) throw new NotFoundError();
    await assignment.lockBranchAssignment(head.branchId, tx);
    if (!(await assignment.shareLockActiveBranch(head.branchId, tx))) {
      throw conflict('BRANCH_INACTIVE');
    }

    const ticket = await admin.lockTicket(ticketId, tx);
    if (!ticket) throw new NotFoundError();
    if (ticket.status !== 'ASSIGNED' && ticket.status !== 'IN_PROGRESS') {
      throw conflict('TICKET_NOT_REASSIGNABLE', { status: ticket.status });
    }
    if (ticket.pastDue) throw conflict('TICKET_DEADLINE_PASSED', { status: ticket.status });
    // The admin acted on a screen that is out of date: somebody else moved the ticket first.
    if (ticket.employeeId !== input.fromEmployeeId) throw conflict('TICKET_STATE_CHANGED');
    if (input.employeeId === ticket.employeeId) throw conflict('TARGET_IS_CURRENT_OWNER');

    // Same answer for a missing, inactive, foreign-branch or admin target: the list of employees is not probed.
    const target = await admin.lockTarget(input.employeeId, head.branchId, tx);
    if (!target) throw conflict('TARGET_NOT_ELIGIBLE');

    const wasInProgress = ticket.status === 'IN_PROGRESS';
    const moved = await tickets.reassign(
      tx,
      ticket.id,
      ticket.employeeId,
      target.id,
      { type: 'ADMIN', id: actorId },
      {
        fromEmployeeId: ticket.employeeId, // ids and codes only: no names, no customer data
        toEmployeeId: target.id,
        reasonCode: input.reasonCode,
        ...(input.note ? { note: input.note } : {}),
        wasInProgress,
      },
    );
    if (!moved) throw conflict('TICKET_STATE_CHANGED');

    await recordAudit(tx, {
      actorId,
      action: 'ticket.reassign',
      targetType: 'ticket',
      targetId: ticket.id,
    });

    return {
      ticketId: ticket.id,
      branchId: head.branchId,
      employeeId: target.id,
      wasInProgress,
      targetOverCapacity: target.openCount >= target.maxOpenTickets,
    };
  });

  requestAssignment(result.branchId); // the old owner has room again; never rejects, not awaited
  return {
    ticketId: result.ticketId,
    status: 'ASSIGNED',
    employeeId: result.employeeId,
    wasInProgress: result.wasInProgress,
    targetOverCapacity: result.targetOverCapacity,
  };
}
