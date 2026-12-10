// @ts-check
import { prisma } from '../../database/prisma.js';
import { sqltag as sql } from '@prisma/client/runtime/client';
import { REPORT_TIMEZONE } from './statistics.policy.js';

/** @typedef {import('../../database/types.js').Db} Db */
/** @typedef {import('@prisma/client/runtime/client').Sql} Sql */
/** @typedef {{ from: Date, to: Date }} Range [from, to): inclusive start, exclusive end */

// M7 statistics (T7.1, ADR-045, docs/plans/m7-statistics-plan.md). READ ONLY: this file never writes.
//
// Rules every query here follows:
//   - aggregation happens in Postgres (count/sum/avg with FILTER, generate_series); rows are never loaded into Node;
//   - tagged templates only: every value is a bound parameter. The few sql fragments below are fixed text
//     with bound parameters inside, never text from a request;
//   - no customer column (customer_name, customer_phone, customer_email, details) is ever selected;
//   - money is integer halalas. sum() is cast to float8 so the driver hands back a JS number (not a BigInt, which
//     JSON cannot carry): exact for integers below 2^53 halalas (about 90 trillion riyals);
//   - avg() of an interval is turned into seconds with extract(epoch ...) and cast to float8 (Prisma cannot read
//     `interval`, and numeric would arrive as a Decimal object).

const TZ = REPORT_TIMEZONE;

// The Riyadh bucket a timestamptz falls in, as a Riyadh-local `timestamp`. Weeks start on Sunday: date_trunc('week')
// starts on Monday, so shift by one day before truncating and back after.
/**
 * @param {Sql} at a timestamptz expression
 * @param {string} granularity 'day' | 'week' | 'month' (already validated by the schema)
 */
const bucketOf = (at, granularity) => sql`
  CASE ${granularity}::text
    WHEN 'day' THEN date_trunc('day', (${at}) AT TIME ZONE ${TZ})
    WHEN 'week' THEN date_trunc('week', ((${at}) AT TIME ZONE ${TZ}) + interval '1 day') - interval '1 day'
    ELSE date_trunc('month', (${at}) AT TIME ZONE ${TZ})
  END`;

// Refunds that really paid money back IN A PERIOD, with WHEN. Includes refunds an admin closed by hand (MANUAL,
// ADR-059): the admin states the money went back outside the system; dated by their 'refunded' event. The refunds table has no success timestamp, so the time
// is the first `refunded` / `refund_succeeded` ticket event the worker writes in the same transaction as
// status = SUCCEEDED (refunds.service.js succeed()), matched by data.refundId. A refund without that event (none are
// expected) falls back to refunds.created_at. Only refunds of a payment with status PAID count: a duplicate charge is
// stored as a FAILED payment, its money is never counted as collected, so its refund is not subtracted either
// (documented gap).
//
// Bounded by the period (M7 follow-up, ADR-047). The first version dated EVERY succeeded refund ever made and then
// filtered, so its cost grew with all history (EXPLAIN on 21 443 refunds). Now it starts from the refund events inside
// [from, to) (partial index ticket_events_refund_at_idx) and keeps an event only if no earlier refund event of the same
// refund exists, which is exactly "the first event is in the period". Same definition, same results (tests unchanged).
// The refundId is compared as text, so a malformed event can never make the query fail.
/**
 * @param {Date} from
 * @param {Date} to
 * @returns {Sql}
 */
const succeededRefundsIn = (from, to) => sql`
  SELECT r.id, p.ticket_id, coalesce(r.amount_halalas, p.amount_halalas) AS amount_halalas,
         e.created_at AS refunded_at
  FROM ticket_events e
  JOIN payments p ON p.ticket_id = e.ticket_id AND p.status = 'PAID'::"PaymentStatus"
  JOIN refunds r ON r.payment_id = p.id AND r.id::text = e.data ->> 'refundId'
                AND r.status IN ('SUCCEEDED'::"RefundStatus", 'MANUAL'::"RefundStatus")
  WHERE e.type IN ('refunded', 'refund_succeeded')
    AND e.created_at >= ${from} AND e.created_at < ${to}
    AND NOT EXISTS (
      SELECT 1 FROM ticket_events earlier
      WHERE earlier.ticket_id = e.ticket_id
        AND earlier.type IN ('refunded', 'refund_succeeded')
        AND earlier.data ->> 'refundId' = e.data ->> 'refundId'
        AND (earlier.created_at, earlier.id) < (e.created_at, e.id))
  UNION ALL
  SELECT r.id, p.ticket_id, coalesce(r.amount_halalas, p.amount_halalas), r.created_at
  FROM refunds r
  JOIN payments p ON p.id = r.payment_id AND p.status = 'PAID'::"PaymentStatus"
  WHERE r.status IN ('SUCCEEDED'::"RefundStatus", 'MANUAL'::"RefundStatus")
    AND r.created_at >= ${from} AND r.created_at < ${to}
    AND NOT EXISTS (
      SELECT 1 FROM ticket_events e
      WHERE e.ticket_id = p.ticket_id
        AND e.type IN ('refunded', 'refund_succeeded')
        AND e.data ->> 'refundId' = r.id::text)`;

// ---- periods --------------------------------------------------------------------------------------------------------

// The last `days` Riyadh calendar days including today, from the DATABASE clock (the project's one clock).
/**
 * @param {number} days
 * @param {Db} [db]
 * @returns {Promise<{ from: Date, to: Date, today: string }>}
 */
export async function presetRange(days, db = prisma) {
  /** @type {{ from: Date, to: Date, today: string }[]} */
  const rows = await db.$queryRaw`
    SELECT ((d - make_interval(days => ${days - 1}::int)) AT TIME ZONE ${TZ}) AS "from",
           ((d + interval '1 day') AT TIME ZONE ${TZ}) AS "to",
           to_char(d, 'YYYY-MM-DD') AS today
    FROM (SELECT date_trunc('day', now() AT TIME ZONE ${TZ}) AS d) x
  `;
  const row = rows[0];
  if (!row) throw new Error('presetRange returned no row');
  return row;
}

// A custom range of Riyadh calendar days, `to` inclusive: [from 00:00, the day after `to` 00:00) Riyadh time.
/**
 * @param {string} fromDate YYYY-MM-DD
 * @param {string} toDate YYYY-MM-DD
 * @param {Db} [db]
 * @returns {Promise<{ from: Date, to: Date, today: string, days: number }>}
 */
export async function customRange(fromDate, toDate, db = prisma) {
  /** @type {{ from: Date, to: Date, today: string, days: number }[]} */
  const rows = await db.$queryRaw`
    SELECT (${fromDate}::date::timestamp AT TIME ZONE ${TZ}) AS "from",
           ((${toDate}::date + 1)::timestamp AT TIME ZONE ${TZ}) AS "to",
           to_char(now() AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS today,
           (${toDate}::date - ${fromDate}::date + 1)::int AS days
  `;
  const row = rows[0];
  if (!row) throw new Error('customRange returned no row');
  return row;
}

// ---- admin ----------------------------------------------------------------------------------------------------------

// KPIs of one period. Each count is by WHEN the thing happened, not by today's status:
//   tickets   = paid in the period (UNPAID and never-paid CANCELLED tickets are not demand);
//   completed = completed_at in the period;   timedOut = timed_out_at in the period (later refunds included);
//   processing time = completed_at - started_at (the employee's own work; reassignment clears started_at, so it is the
//     time of the employee who completed it); customer wait = completed_at - paid_at. Two metrics, never mixed.
//   Durations that are negative or have a missing end are excluded.
/**
 * @param {Range} range
 * @param {Db} [db]
 */
export async function ticketKpis({ from, to }, db = prisma) {
  /** @type {{ tickets: number, completed: number, timedOut: number, avgProcessingSeconds: number | null, avgCustomerWaitSeconds: number | null }[]} */
  const rows = await db.$queryRaw`
    SELECT count(*) FILTER (WHERE paid_at >= ${from} AND paid_at < ${to})::int AS tickets,
           count(*) FILTER (WHERE completed_at >= ${from} AND completed_at < ${to})::int AS completed,
           count(*) FILTER (WHERE timed_out_at >= ${from} AND timed_out_at < ${to})::int AS "timedOut",
           (avg(extract(epoch FROM completed_at - started_at)) FILTER (
              WHERE completed_at >= ${from} AND completed_at < ${to}
                AND started_at IS NOT NULL AND completed_at >= started_at))::float8 AS "avgProcessingSeconds",
           (avg(extract(epoch FROM completed_at - paid_at)) FILTER (
              WHERE completed_at >= ${from} AND completed_at < ${to}
                AND paid_at IS NOT NULL AND completed_at >= paid_at))::float8 AS "avgCustomerWaitSeconds"
    FROM tickets
    WHERE (paid_at >= ${from} AND paid_at < ${to})
       OR (completed_at >= ${from} AND completed_at < ${to})
       OR (timed_out_at >= ${from} AND timed_out_at < ${to})
  `;
  return (
    rows[0] ?? {
      tickets: 0,
      completed: 0,
      timedOut: 0,
      avgProcessingSeconds: null,
      avgCustomerWaitSeconds: null,
    }
  );
}

// Money of one period. Collected = PAID payments by payments.paid_at (the money really taken, never ticket prices;
// one PAID payment per ticket at most, by a unique index, so nothing is counted twice). Refunded = SUCCEEDED and MANUAL
// (ADR-059) refunds by the time they succeeded or were closed. PENDING and FAILED refunds are NOT refunded money.
/**
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ collectedHalalas: number, refundedHalalas: number }>}
 */
export async function moneyTotals({ from, to }, db = prisma) {
  /** @type {{ collectedHalalas: number, refundedHalalas: number }[]} */
  const rows = await db.$queryRaw`
    SELECT
      (SELECT coalesce(sum(amount_halalas), 0)::float8 FROM payments
        WHERE status = 'PAID'::"PaymentStatus" AND paid_at >= ${from} AND paid_at < ${to}) AS "collectedHalalas",
      (SELECT coalesce(sum(amount_halalas), 0)::float8 FROM (${succeededRefundsIn(from, to)}) r)
        AS "refundedHalalas"
  `;
  return rows[0] ?? { collectedHalalas: 0, refundedHalalas: 0 };
}

// Tickets paid in the period, per CURRENT status. Statuses with no ticket are absent (the service fills zeros).
/**
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ status: string, count: number }[]>}
 */
export function statusDistribution({ from, to }, db = prisma) {
  return db.$queryRaw`
    SELECT status::text AS status, count(*)::int AS count
    FROM tickets
    WHERE paid_at >= ${from} AND paid_at < ${to}
    GROUP BY status
  `;
}

// Open work right now (a snapshot, not tied to the period), with the database time it was taken at.
/**
 * @param {Db} [db]
 * @returns {Promise<{ unassigned: number, assigned: number, inProgress: number, asOf: Date }>}
 */
export async function openSnapshot(db = prisma) {
  /** @type {{ unassigned: number, assigned: number, inProgress: number, asOf: Date }[]} */
  const rows = await db.$queryRaw`
    SELECT count(*) FILTER (WHERE status = 'PAID_UNASSIGNED'::"TicketStatus")::int AS unassigned,
           count(*) FILTER (WHERE status = 'ASSIGNED'::"TicketStatus")::int AS assigned,
           count(*) FILTER (WHERE status = 'IN_PROGRESS'::"TicketStatus")::int AS "inProgress",
           now() AS "asOf"
    FROM tickets
    WHERE status IN ('PAID_UNASSIGNED'::"TicketStatus", 'ASSIGNED'::"TicketStatus", 'IN_PROGRESS'::"TicketStatus")
  `;
  const row = rows[0];
  if (!row) throw new Error('openSnapshot returned no row');
  return row;
}

// Operational queues (not tied to the period): refunds still waiting for the worker or failed for good, and customer
// emails that failed for good. All refunds count here, duplicate charges included: this is "money we still owe".
/**
 * @param {Db} [db]
 * @returns {Promise<{ pendingRefundsHalalas: number, pendingRefunds: number, failedRefunds: number, failedEmails: number }>}
 */
export async function operationalQueues(db = prisma) {
  /** @type {{ pendingRefundsHalalas: number, pendingRefunds: number, failedRefunds: number, failedEmails: number }[]} */
  const rows = await db.$queryRaw`
    SELECT
      (SELECT coalesce(sum(coalesce(r.amount_halalas, p.amount_halalas)), 0)::float8
         FROM refunds r JOIN payments p ON p.id = r.payment_id
        WHERE r.status = 'PENDING'::"RefundStatus") AS "pendingRefundsHalalas",
      (SELECT count(*)::int FROM refunds WHERE status = 'PENDING'::"RefundStatus") AS "pendingRefunds",
      (SELECT count(*)::int FROM refunds WHERE status = 'FAILED'::"RefundStatus") AS "failedRefunds",
      (SELECT count(*)::int FROM email_outbox WHERE status = 'FAILED'::"EmailStatus") AS "failedEmails"
  `;
  return (
    rows[0] ?? { pendingRefundsHalalas: 0, pendingRefunds: 0, failedRefunds: 0, failedEmails: 0 }
  );
}

// One row per Riyadh day/week/month of the period, empty buckets included (zeros), oldest first.
// Each event is bucketed by its own time: a ticket paid on Monday and completed on Tuesday adds to Monday's tickets
// and Tuesday's completed. The first and last buckets of a week/month view can be partial (the period's edges).
/**
 * @param {Range} range
 * @param {string} granularity 'day' | 'week' | 'month'
 * @param {string} step '1 day' | '1 week' | '1 month' (from GRANULARITY_STEP)
 * @param {Db} [db]
 * @returns {Promise<{ start: string, tickets: number, completed: number, timedOut: number, collectedHalalas: number, refundedHalalas: number }[]>}
 */
export function trendBuckets({ from, to }, granularity, step, db = prisma) {
  const first = bucketOf(sql`${from}::timestamptz`, granularity);
  const last = bucketOf(sql`${to}::timestamptz - interval '1 microsecond'`, granularity);
  const at = bucketOf(sql`ev.at`, granularity);
  return db.$queryRaw`
    WITH ev AS (
      SELECT paid_at AS at, 1 AS tickets, 0 AS completed, 0 AS timed_out, 0 AS collected, 0 AS refunded
        FROM tickets WHERE paid_at >= ${from} AND paid_at < ${to}
      UNION ALL
      SELECT completed_at, 0, 1, 0, 0, 0
        FROM tickets WHERE completed_at >= ${from} AND completed_at < ${to}
      UNION ALL
      SELECT timed_out_at, 0, 0, 1, 0, 0
        FROM tickets WHERE timed_out_at >= ${from} AND timed_out_at < ${to}
      UNION ALL
      SELECT paid_at, 0, 0, 0, amount_halalas, 0
        FROM payments WHERE status = 'PAID'::"PaymentStatus" AND paid_at >= ${from} AND paid_at < ${to}
      UNION ALL
      SELECT r.refunded_at, 0, 0, 0, 0, r.amount_halalas
        FROM (${succeededRefundsIn(from, to)}) r
    ),
    bucketed AS (SELECT ${at} AS b, ev.* FROM ev),
    series AS (SELECT generate_series(${first}, ${last}, ${step}::interval) AS b)
    SELECT to_char(s.b, 'YYYY-MM-DD') AS start,
           coalesce(sum(x.tickets), 0)::int AS tickets,
           coalesce(sum(x.completed), 0)::int AS completed,
           coalesce(sum(x.timed_out), 0)::int AS "timedOut",
           coalesce(sum(x.collected), 0)::float8 AS "collectedHalalas",
           coalesce(sum(x.refunded), 0)::float8 AS "refundedHalalas"
    FROM series s
    LEFT JOIN bucketed x ON x.b = s.b
    GROUP BY s.b
    ORDER BY s.b
  `;
}

// Tickets paid in the period per category, through the service's CURRENT group (a service moved to another group
// later counts in its new category: documented limitation). Active categories with no ticket are listed with 0.
/**
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ id: number, nameAr: string, tickets: number }[]>}
 */
export function ticketsByCategory({ from, to }, db = prisma) {
  return db.$queryRaw`
    SELECT c.id, c.name_ar AS "nameAr", count(t.id)::int AS tickets
    FROM categories c
    LEFT JOIN service_groups g ON g.category_id = c.id
    LEFT JOIN services s ON s.service_group_id = g.id
    LEFT JOIN tickets t ON t.service_id = s.id AND t.paid_at >= ${from} AND t.paid_at < ${to}
    GROUP BY c.id, c.name_ar, c.active, c.sort_order
    HAVING c.active OR count(t.id) > 0
    ORDER BY tickets DESC, c.sort_order, c.id
  `;
}

// Per branch: tickets paid, completed, timed out and money collected in the period. One aggregate per metric,
// joined on branch id (no query per branch). Active branches with nothing are listed with zeros.
/**
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ id: number, nameAr: string, tickets: number, completed: number, timedOut: number, collectedHalalas: number }[]>}
 */
export function ticketsByBranch({ from, to }, db = prisma) {
  return db.$queryRaw`
    WITH t AS (
      SELECT branch_id,
             count(*) FILTER (WHERE paid_at >= ${from} AND paid_at < ${to})::int AS tickets,
             count(*) FILTER (WHERE completed_at >= ${from} AND completed_at < ${to})::int AS completed,
             count(*) FILTER (WHERE timed_out_at >= ${from} AND timed_out_at < ${to})::int AS timed_out
      FROM tickets
      WHERE (paid_at >= ${from} AND paid_at < ${to})
         OR (completed_at >= ${from} AND completed_at < ${to})
         OR (timed_out_at >= ${from} AND timed_out_at < ${to})
      GROUP BY branch_id
    ),
    m AS (
      SELECT tk.branch_id, sum(p.amount_halalas)::float8 AS collected
      FROM payments p JOIN tickets tk ON tk.id = p.ticket_id
      WHERE p.status = 'PAID'::"PaymentStatus" AND p.paid_at >= ${from} AND p.paid_at < ${to}
      GROUP BY tk.branch_id
    )
    SELECT b.id, b.name_ar AS "nameAr",
           coalesce(t.tickets, 0)::int AS tickets,
           coalesce(t.completed, 0)::int AS completed,
           coalesce(t.timed_out, 0)::int AS "timedOut",
           coalesce(m.collected, 0)::float8 AS "collectedHalalas"
    FROM branches b
    LEFT JOIN t ON t.branch_id = b.id
    LEFT JOIN m ON m.branch_id = b.id
    WHERE b.active OR t.branch_id IS NOT NULL OR m.branch_id IS NOT NULL
    ORDER BY tickets DESC, b.id
  `;
}

// Employee performance (T7.4). Finished work is credited to tickets.employee_id at completion or timeout, i.e. whoever
// held the ticket last (a reassignment moves the ticket and clears started_at). Open tickets are a snapshot. Inactive
// employees appear only if they finished something in the period. No email, no customer data.
/**
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ id: number, fullName: string, branchId: number | null, branchName: string | null, active: boolean, capacity: number, openTickets: number, completed: number, timedOut: number, avgProcessingSeconds: number | null }[]>}
 */
export function employeePerformance({ from, to }, db = prisma) {
  return db.$queryRaw`
    WITH fin AS (
      SELECT employee_id,
             count(*) FILTER (WHERE completed_at >= ${from} AND completed_at < ${to})::int AS completed,
             count(*) FILTER (WHERE timed_out_at >= ${from} AND timed_out_at < ${to})::int AS timed_out,
             (avg(extract(epoch FROM completed_at - started_at)) FILTER (
                WHERE completed_at >= ${from} AND completed_at < ${to}
                  AND started_at IS NOT NULL AND completed_at >= started_at))::float8 AS avg_processing
      FROM tickets
      WHERE employee_id IS NOT NULL
        AND ((completed_at >= ${from} AND completed_at < ${to})
          OR (timed_out_at >= ${from} AND timed_out_at < ${to}))
      GROUP BY employee_id
    ),
    open AS (
      SELECT employee_id, count(*)::int AS open_tickets
      FROM tickets
      WHERE status IN ('ASSIGNED'::"TicketStatus", 'IN_PROGRESS'::"TicketStatus")
      GROUP BY employee_id
    )
    SELECT e.id,
           e.full_name AS "fullName",
           e.branch_id AS "branchId",
           b.name_ar AS "branchName",
           e.active,
           e.max_open_tickets AS capacity,
           coalesce(open.open_tickets, 0)::int AS "openTickets",
           coalesce(fin.completed, 0)::int AS completed,
           coalesce(fin.timed_out, 0)::int AS "timedOut",
           fin.avg_processing AS "avgProcessingSeconds"
    FROM employees e
    LEFT JOIN branches b ON b.id = e.branch_id
    LEFT JOIN fin ON fin.employee_id = e.id
    LEFT JOIN open ON open.employee_id = e.id
    WHERE e.role = 'EMPLOYEE'::"EmployeeRole" AND (e.active OR fin.employee_id IS NOT NULL)
  `;
}

// ---- employee (T7.2): every query takes the employee id from the SESSION (the controller passes req.staff.id) -------

// One employee's own numbers. Uses the (employee_id, status) index.
/**
 * @param {number} employeeId
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ completed: number, timedOut: number, avgProcessingSeconds: number | null, assigned: number, inProgress: number, awaitingNotification: number }>}
 */
export async function employeeOverview(employeeId, { from, to }, db = prisma) {
  /** @type {{ completed: number, timedOut: number, avgProcessingSeconds: number | null, assigned: number, inProgress: number, awaitingNotification: number }[]} */
  const rows = await db.$queryRaw`
    SELECT count(*) FILTER (WHERE completed_at >= ${from} AND completed_at < ${to})::int AS completed,
           count(*) FILTER (WHERE timed_out_at >= ${from} AND timed_out_at < ${to})::int AS "timedOut",
           (avg(extract(epoch FROM completed_at - started_at)) FILTER (
              WHERE completed_at >= ${from} AND completed_at < ${to}
                AND started_at IS NOT NULL AND completed_at >= started_at))::float8 AS "avgProcessingSeconds",
           count(*) FILTER (WHERE status = 'ASSIGNED'::"TicketStatus")::int AS assigned,
           count(*) FILTER (WHERE status = 'IN_PROGRESS'::"TicketStatus")::int AS "inProgress",
           count(*) FILTER (WHERE status = 'COMPLETED'::"TicketStatus" AND notified_at IS NULL)::int
             AS "awaitingNotification"
    FROM tickets
    WHERE employee_id = ${employeeId}
  `;
  return (
    rows[0] ?? {
      completed: 0,
      timedOut: 0,
      avgProcessingSeconds: null,
      assigned: 0,
      inProgress: 0,
      awaitingNotification: 0,
    }
  );
}

// One employee's completed tickets per Riyadh day of the period, empty days included.
/**
 * @param {number} employeeId
 * @param {Range} range
 * @param {Db} [db]
 * @returns {Promise<{ start: string, completed: number }[]>}
 */
export function employeeCompletedByDay(employeeId, { from, to }, db = prisma) {
  return db.$queryRaw`
    WITH done AS (
      SELECT date_trunc('day', completed_at AT TIME ZONE ${TZ}) AS d, count(*)::int AS n
      FROM tickets
      WHERE employee_id = ${employeeId} AND completed_at >= ${from} AND completed_at < ${to}
      GROUP BY 1
    ),
    series AS (
      SELECT generate_series(
        date_trunc('day', ${from}::timestamptz AT TIME ZONE ${TZ}),
        date_trunc('day', (${to}::timestamptz - interval '1 microsecond') AT TIME ZONE ${TZ}),
        interval '1 day') AS d
    )
    SELECT to_char(s.d, 'YYYY-MM-DD') AS start, coalesce(done.n, 0)::int AS completed
    FROM series s LEFT JOIN done ON done.d = s.d
    ORDER BY s.d
  `;
}
