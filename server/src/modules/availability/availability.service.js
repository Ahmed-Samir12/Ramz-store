import { runInTransaction } from '../../database/prisma.js';
import { UnauthorizedError } from '../../shared/errors.js';
import { requestAssignment } from '../tickets/assignment.trigger.js';
import * as repo from './availability.repository.js';
import { computeStatus, PRESENCE_STATUSES } from './availability.status.js';

function toPresence(row) {
  return {
    status: computeStatus({
      online: row.online,
      pref: row.availabilityPref,
      openCount: row.openCount,
      capacity: row.maxOpenTickets,
    }),
    pref: row.availabilityPref,
    openTickets: row.openCount,
    capacity: row.maxOpenTickets,
  };
}

// Every 60 seconds from the employee's open page. Returns the fresh presence so the card can update.
// Assignment is requested ONLY when the employee comes back from offline (a waiting ticket may be for them), and
// AFTER the transaction commits. It is not awaited: the heartbeat answer must never wait for a backlog.
export async function heartbeat(employeeId) {
  const result = await runInTransaction(async (tx) => {
    const before = await repo.lockOwnEmployee(employeeId, tx);
    if (!before) throw new UnauthorizedError(); // deactivated since the session check, or not an employee
    await repo.markSeen(employeeId, tx);
    const presence = toPresence(await repo.readOwnPresence(employeeId, tx));
    return {
      presence,
      branchId: before.branchId,
      assign: before.wasOffline && before.availabilityPref === 'AVAILABLE',
    };
  });

  if (result.assign) requestAssignment(result.branchId); // never rejects (assignment.trigger.js)
  return { presence: result.presence, assignmentRequested: result.assign };
}

// The AVAILABLE / AWAY toggle. Switching to AVAILABLE can free waiting tickets, so it requests assignment.
export async function setPreference(employeeId, pref) {
  const result = await runInTransaction(async (tx) => {
    const current = await repo.lockOwnEmployee(employeeId, tx);
    if (!current) throw new UnauthorizedError();
    await repo.setPreference(employeeId, pref, tx);
    return {
      presence: toPresence(await repo.readOwnPresence(employeeId, tx)),
      branchId: current.branchId,
    };
  });

  const assign = pref === 'AVAILABLE';
  if (assign) requestAssignment(result.branchId);
  return { presence: result.presence, assignmentRequested: assign };
}

// ---- T4.3: the admin board ---------------------------------------------------------------------------------------

export async function getBoard() {
  const [branches, employees, waiting] = await Promise.all([
    repo.listActiveBranches(),
    repo.listBoardEmployees(),
    repo.countWaitingByBranch(),
  ]);
  const waitingOf = new Map(waiting.map((row) => [row.branchId, row]));

  return {
    branches: branches.map((branch) => {
      const rows = employees
        .filter((employee) => employee.branchId === branch.id)
        .map((employee) => ({
          id: employee.id,
          fullName: employee.fullName,
          status: computeStatus({
            online: employee.online,
            pref: employee.availabilityPref,
            openCount: employee.openTickets,
            capacity: employee.capacity,
          }),
          openTickets: employee.openTickets,
          capacity: employee.capacity,
          lastSeenAgoSeconds: employee.lastSeenAgoSeconds, // null: never seen
        }));

      const counts = Object.fromEntries(PRESENCE_STATUSES.map((status) => [status, 0]));
      for (const row of rows) counts[row.status] += 1;

      const w = waitingOf.get(branch.id);
      return {
        id: branch.id,
        nameAr: branch.nameAr,
        waiting: w?.waiting ?? 0,
        waitingLong: w?.waitingLong ?? 0,
        counts,
        employees: rows,
      };
    }),
  };
}
