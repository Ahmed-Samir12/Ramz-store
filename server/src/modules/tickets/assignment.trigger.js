import { logger } from '../../shared/logger.js';
import * as repo from './assignment.repository.js';
import { assignPendingForBranch } from './assignment.service.js';

// What payments, presence and the job call. Two guarantees:
//  1. It NEVER throws: a payment must not fail because assignment failed (the job retries within a minute).
//  2. Requests for the same branch are merged: if a run is already going, the caller joins it, and ONE more pass runs
//     afterwards. A burst of 50 payments needs 2 passes, not 50 transactions waiting on one lock (the pool has 10).
const running = new Map(); // branchId -> { again, promise }

export function requestAssignment(branchId) {
  const current = running.get(branchId);
  if (current) {
    current.again = true;
    return current.promise;
  }

  const entry = { again: false, promise: null };
  entry.promise = (async () => {
    try {
      // The catch is INSIDE the loop (review B2, ADR-042): a request that arrived during a pass that then failed has
      // set `again`, and must still get its pass now, not up to a minute later from the job. Bounded: every extra
      // pass needs a new request to have arrived during the previous one.
      do {
        entry.again = false;
        try {
          await assignPendingForBranch(branchId);
        } catch (err) {
          logger.error({ err, branchId }, 'assignment failed; the next trigger or job retries');
        }
      } while (entry.again);
    } finally {
      running.delete(branchId); // no await between the loop check and here, so no request can be lost
    }
  })();
  running.set(branchId, entry);
  return entry.promise;
}

// For tests: resolves when no assignment run is in flight. A trigger is fire-and-forget by design, so a test that
// resets the database must wait for it, or the next TRUNCATE can deadlock with the run's last transaction.
export async function idle() {
  while (running.size > 0) {
    await Promise.all([...running.values()].map((entry) => entry.promise));
  }
}

// The one-minute job: every branch that has a paid ticket waiting.
export async function drainWaitingBranches() {
  const rows = await repo.listBranchesWithWaitingTickets();
  for (const { branchId } of rows) await requestAssignment(branchId);
  return rows.length;
}
