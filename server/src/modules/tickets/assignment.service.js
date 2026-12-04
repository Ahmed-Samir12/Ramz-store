import { runInTransaction } from '../../database/prisma.js';
import { logger } from '../../shared/logger.js';
import * as repo from './assignment.repository.js';
import { CANDIDATES_TO_TRY, MAX_ASSIGNMENTS_PER_RUN } from './assignment.policy.js';
import * as tickets from './tickets.repository.js';

// Assigns the oldest waiting paid ticket of a branch to the best available employee (ADR-009, ADR-031).
// One transaction, one ticket. Returns { assigned: true, ticketId, employeeId, openCountBefore } or
// { assigned: false, reason } where reason is branch_inactive | no_ticket | no_candidate | ticket_changed.
// A lock timeout or database error THROWS: the triggers log it and the job retries.
export function assignNext(branchId) {
  return runInTransaction(async (tx) => {
    await repo.setLockTimeout(tx);
    await repo.lockBranchAssignment(branchId, tx);

    if (!(await repo.shareLockActiveBranch(branchId, tx))) {
      return { assigned: false, reason: 'branch_inactive' };
    }

    const ticket = await repo.lockOldestWaitingTicket(branchId, tx);
    if (!ticket) return { assigned: false, reason: 'no_ticket' };

    const candidates = await repo.listCandidates(branchId, CANDIDATES_TO_TRY, tx);
    for (const candidate of candidates) {
      const employee = await repo.lockCandidate(candidate.id, branchId, tx);
      // null: deactivated, away, offline or moved since the ranking. Full: capacity changed. Try the next one.
      if (!employee || employee.openCount >= employee.maxOpenTickets) continue;

      const moved = await tickets.assign(tx, ticket.id, employee.id, {
        openCountBefore: employee.openCount, // ids and counts only: no personal data in events
      });
      if (!moved) return { assigned: false, reason: 'ticket_changed' };

      await repo.touchLastAssigned(employee.id, tx);
      return {
        assigned: true,
        ticketId: ticket.id,
        employeeId: employee.id,
        openCountBefore: employee.openCount,
      };
    }
    return { assigned: false, reason: 'no_candidate' };
  });
}

// Keeps assigning until nothing more can be assigned. Each ticket is its own transaction, so the branch lock is
// free between tickets and a payment is never held up behind a long backlog.
export async function assignPendingForBranch(branchId, { max = MAX_ASSIGNMENTS_PER_RUN } = {}) {
  const done = [];
  for (let attempt = 0; attempt < max; attempt += 1) {
    const result = await assignNext(branchId);
    if (result.assigned) {
      done.push(result);
    } else if (result.reason !== 'ticket_changed') {
      break;
    }
  }
  if (done.length > 0) logger.info({ branchId, assigned: done.length }, 'tickets assigned');
  return done;
}
