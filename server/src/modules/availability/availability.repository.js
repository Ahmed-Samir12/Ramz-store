import { prisma } from '../../database/prisma.js';
import { ONLINE_WINDOW_SECONDS } from '../tickets/assignment.policy.js';

// "Online" is defined in SQL with the DATABASE clock, identically to the candidate query in
// assignment.repository.js. If one changes, change the other.

// The employee's own row, locked until the transaction ends. Only active EMPLOYEE rows: a deactivated account,
// or an admin, gets null. `wasOffline` is read BEFORE markSeen overwrites last_seen_at.
export async function lockOwnEmployee(employeeId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT e.branch_id AS "branchId",
           e.availability_pref::text AS "availabilityPref",
           NOT COALESCE(
             e.last_seen_at > now() - (${ONLINE_WINDOW_SECONDS}::int * interval '1 second'), FALSE
           ) AS "wasOffline"
    FROM employees e
    WHERE e.id = ${employeeId} AND e.active AND e.role = 'EMPLOYEE'
    FOR UPDATE OF e
  `;
  return rows[0] ?? null;
}

// Deliberately does not touch updated_at: a heartbeat is not an edit of the account.
export function markSeen(employeeId, db = prisma) {
  return db.$executeRaw`UPDATE employees SET last_seen_at = now() WHERE id = ${employeeId}`;
}

// Changing the preference also counts as "seen": the person is obviously there.
export function setPreference(employeeId, pref, db = prisma) {
  return db.$executeRaw`
    UPDATE employees
    SET availability_pref = ${pref}::"AvailabilityPref", last_seen_at = now()
    WHERE id = ${employeeId}
  `;
}

// The open count is DERIVED, never stored (ADR-009). Uses the partial index tickets_employee_open_idx.
export async function readOwnPresence(employeeId, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT e.branch_id AS "branchId",
           e.availability_pref::text AS "availabilityPref",
           e.max_open_tickets AS "maxOpenTickets",
           COALESCE(
             e.last_seen_at > now() - (${ONLINE_WINDOW_SECONDS}::int * interval '1 second'), FALSE
           ) AS online,
           (SELECT count(*)::int FROM tickets t
             WHERE t.employee_id = e.id AND t.status IN ('ASSIGNED', 'IN_PROGRESS')) AS "openCount"
    FROM employees e
    WHERE e.id = ${employeeId} AND e.active AND e.role = 'EMPLOYEE'
  `;
  return rows[0] ?? null;
}

// ---- the admin board (T4.3) ----------------------------------------------------------------------------------

export function listActiveBranches(db = prisma) {
  return db.branch.findMany({
    where: { active: true },
    select: { id: true, nameAr: true },
    orderBy: { id: 'asc' },
  });
}

// One round trip, counts included. `lastSeenAgoSeconds` is computed by the database so a browser with a wrong
// clock cannot show a wrong "last seen". No email, no phone: an admin board needs names only.
export function listBoardEmployees(db = prisma) {
  return db.$queryRaw`
    SELECT e.id,
           e.full_name AS "fullName",
           e.branch_id AS "branchId",
           e.max_open_tickets AS "capacity",
           e.availability_pref::text AS "availabilityPref",
           COALESCE(
             e.last_seen_at > now() - (${ONLINE_WINDOW_SECONDS}::int * interval '1 second'), FALSE
           ) AS online,
           (EXTRACT(EPOCH FROM (now() - e.last_seen_at)))::int AS "lastSeenAgoSeconds",
           (SELECT count(*)::int FROM tickets t
             WHERE t.employee_id = e.id AND t.status IN ('ASSIGNED', 'IN_PROGRESS')) AS "openTickets"
    FROM employees e
    WHERE e.active AND e.role = 'EMPLOYEE' AND e.branch_id IS NOT NULL
    ORDER BY e.full_name, e.id
  `;
}

// Paid tickets nobody has taken yet, per branch. "Long" = waiting more than 15 minutes (ADR-009 alert threshold).
export function countWaitingByBranch(db = prisma) {
  return db.$queryRaw`
    SELECT branch_id AS "branchId",
           count(*)::int AS waiting,
           (count(*) FILTER (WHERE paid_at < now() - interval '15 minutes'))::int AS "waitingLong"
    FROM tickets
    WHERE status = 'PAID_UNASSIGNED'::"TicketStatus"
    GROUP BY branch_id
  `;
}
