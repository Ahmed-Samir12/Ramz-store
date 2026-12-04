import { prisma } from '../../database/prisma.js';
import {
  ASSIGNMENT_LOCK_NAMESPACE,
  LOCK_TIMEOUT_MS,
  ONLINE_WINDOW_SECONDS,
} from './assignment.policy.js';

// Reads and locks for assignment. This file never changes ticket status: tickets.repository.js does (ADR-029).
// Lock order, always: advisory branch lock -> branch (share) -> ticket -> employee.

// Applies to the advisory lock and the row locks of THIS transaction only (set_config(..., true)).
export function setLockTimeout(db) {
  return db.$queryRaw`SELECT set_config('lock_timeout', ${String(LOCK_TIMEOUT_MS)}, true)`;
}

// One assignment at a time per branch. Returns void, so $executeRaw (ADR-017).
export function lockBranchAssignment(branchId, db = prisma) {
  return db.$executeRaw`
    SELECT pg_advisory_xact_lock(${ASSIGNMENT_LOCK_NAMESPACE}::int, ${branchId}::int)
  `;
}

// ADR-023 decision 7: "deactivate branch" takes FOR UPDATE; everything that puts work INTO a branch takes FOR SHARE.
export async function shareLockActiveBranch(branchId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id FROM branches WHERE id = ${branchId} AND active = TRUE FOR SHARE
  `;
  return rows[0] ?? null;
}

// The oldest paid ticket of the branch that still has time left. A ticket past its deadline belongs to the sweeper.
// SKIP LOCKED: a ticket the sweeper or a payment holds right now is left alone, not waited for.
export async function lockOldestWaitingTicket(branchId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id FROM tickets
    WHERE branch_id = ${branchId}
      AND status = 'PAID_UNASSIGNED'::"TicketStatus"
      AND due_at > now()
    ORDER BY paid_at, id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  `;
  return rows[0] ?? null;
}

// Ranked candidates (no locks): fewest open tickets, then the longest since the last assignment, then id.
// The open count is DERIVED, never stored (ADR-009).
export function listCandidates(branchId, limit, db = prisma) {
  return db.$queryRaw`
    SELECT c.id
    FROM (
      SELECT e.id, e.max_open_tickets, e.last_assigned_at,
             (SELECT count(*)::int FROM tickets t
               WHERE t.employee_id = e.id AND t.status IN ('ASSIGNED', 'IN_PROGRESS')) AS open_count
      FROM employees e
      WHERE e.branch_id = ${branchId}
        AND e.role = 'EMPLOYEE'
        AND e.active
        AND e.availability_pref = 'AVAILABLE'
        AND e.last_seen_at > now() - (${ONLINE_WINDOW_SECONDS}::int * interval '1 second')
    ) c
    WHERE c.open_count < c.max_open_tickets
    ORDER BY c.open_count ASC, c.last_assigned_at ASC NULLS FIRST, c.id ASC
    LIMIT ${limit}::int
  `;
}

// Locks ONE candidate and re-checks every condition on the locked row. If a deactivation holds the row, this waits
// for it and then sees the new value: that is the contract that closes "assignment to an employee being
// deactivated" (ADR-022). Deactivation does setActive first, then counts; we lock first, then assign.
export async function lockCandidate(employeeId, branchId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT e.id,
           e.max_open_tickets AS "maxOpenTickets",
           (SELECT count(*)::int FROM tickets t
             WHERE t.employee_id = e.id AND t.status IN ('ASSIGNED', 'IN_PROGRESS')) AS "openCount"
    FROM employees e
    WHERE e.id = ${employeeId}
      AND e.branch_id = ${branchId}
      AND e.role = 'EMPLOYEE'
      AND e.active
      AND e.availability_pref = 'AVAILABLE'
      AND e.last_seen_at > now() - (${ONLINE_WINDOW_SECONDS}::int * interval '1 second')
    FOR UPDATE OF e
  `;
  return rows[0] ?? null;
}

// clock_timestamp(), not now(): now() is the start of the transaction, which would break the fairness order.
export function touchLastAssigned(employeeId, db = prisma) {
  return db.$executeRaw`
    UPDATE employees SET last_assigned_at = clock_timestamp() WHERE id = ${employeeId}
  `;
}

// For the one-minute job.
export function listBranchesWithWaitingTickets(db = prisma) {
  return db.$queryRaw`
    SELECT DISTINCT branch_id AS "branchId"
    FROM tickets
    WHERE status = 'PAID_UNASSIGNED'::"TicketStatus" AND due_at > now()
  `;
}
