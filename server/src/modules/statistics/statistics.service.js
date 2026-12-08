import { ValidationError } from '../../shared/errors.js';
import {
  DEFAULT_PERIOD,
  GRANULARITY_STEP,
  MAX_CUSTOM_DAYS,
  OPEN_STATUSES,
  PERIOD_DAYS,
  REPORT_TIMEZONE,
} from './statistics.policy.js';
import * as repo from './statistics.repository.js';

// M7 statistics (T7.1–T7.4, ADR-045). Turns validated query parameters into a period, runs the independent
// aggregates in parallel and shapes the answers. Read only. Definitions: docs/plans/m7-statistics-plan.md.

// Every TicketStatus, in lifecycle order, so the distribution always has the same keys (zeros included).
const ALL_STATUSES = Object.freeze([
  'UNPAID',
  'PAID_UNASSIGNED',
  'ASSIGNED',
  'IN_PROGRESS',
  'COMPLETED',
  'TIMED_OUT',
  'REFUND_PENDING',
  'REFUNDED',
  'REFUND_FAILED',
  'CANCELLED',
]);

const iso = (date) => new Date(date).toISOString();
const money = (value) => Math.round(Number(value ?? 0)); // float8 sum of integers: already whole, made explicit
const seconds = (value) => (value === null || value === undefined ? null : Math.round(value));

function rangeError(path, message) {
  return new ValidationError([{ location: 'query', path, code: 'custom', message }]);
}

// { period } (preset) or { from, to } (custom, admin only) -> the [from, to) range, the previous range of the same
// length right before it, and labels for the UI. All boundaries come from the database clock.
export async function resolvePeriod(query) {
  let range;
  let key;
  let days;
  if (query.from && query.to) {
    range = await repo.customRange(query.from, query.to);
    if (query.to > range.today) throw rangeError('to', 'in_future');
    if (range.days > MAX_CUSTOM_DAYS) throw rangeError('from', 'range_too_long');
    key = 'custom';
    days = range.days;
  } else {
    key = query.period ?? DEFAULT_PERIOD;
    days = PERIOD_DAYS[key];
    range = await repo.presetRange(days);
  }
  const from = new Date(range.from);
  const to = new Date(range.to);
  const length = to.getTime() - from.getTime();
  return {
    current: { from, to },
    previous: { from: new Date(from.getTime() - length), to: from },
    view: { key, days, from: iso(from), to: iso(to), timezone: REPORT_TIMEZONE },
  };
}

function kpiView(tickets, money_) {
  const collectedHalalas = money(money_.collectedHalalas);
  const refundedHalalas = money(money_.refundedHalalas);
  return {
    tickets: tickets.tickets,
    completed: tickets.completed,
    timedOut: tickets.timedOut,
    avgProcessingSeconds: seconds(tickets.avgProcessingSeconds),
    avgCustomerWaitSeconds: seconds(tickets.avgCustomerWaitSeconds),
    collectedHalalas,
    refundedHalalas,
    netHalalas: collectedHalalas - refundedHalalas,
  };
}

// GET /admin/statistics/overview
export async function adminOverview(query) {
  const period = await resolvePeriod(query);
  const [tickets, moneyNow, ticketsBefore, moneyBefore, byStatus, open, queues] = await Promise.all(
    [
      repo.ticketKpis(period.current),
      repo.moneyTotals(period.current),
      repo.ticketKpis(period.previous),
      repo.moneyTotals(period.previous),
      repo.statusDistribution(period.current),
      repo.openSnapshot(),
      repo.operationalQueues(),
    ],
  );
  const counts = new Map(byStatus.map((row) => [row.status, row.count]));
  return {
    period: period.view,
    previousPeriod: { from: iso(period.previous.from), to: iso(period.previous.to) },
    kpis: kpiView(tickets, moneyNow),
    previous: kpiView(ticketsBefore, moneyBefore),
    open: {
      unassigned: open.unassigned,
      assigned: open.assigned,
      inProgress: open.inProgress,
      total: open.unassigned + open.assigned + open.inProgress,
      statuses: OPEN_STATUSES,
      asOf: iso(open.asOf),
    },
    byStatus: ALL_STATUSES.map((status) => ({ status, count: counts.get(status) ?? 0 })),
    refundsQueue: {
      pending: queues.pendingRefunds,
      pendingHalalas: money(queues.pendingRefundsHalalas),
      failed: queues.failedRefunds,
    },
    failedEmails: queues.failedEmails,
  };
}

// GET /admin/statistics/trends
export async function adminTrends(query) {
  const period = await resolvePeriod(query);
  const { granularity } = query;
  const rows = await repo.trendBuckets(period.current, granularity, GRANULARITY_STEP[granularity]);
  return {
    period: period.view,
    granularity,
    buckets: rows.map((row) => ({
      start: row.start,
      tickets: row.tickets,
      completed: row.completed,
      timedOut: row.timedOut,
      collectedHalalas: money(row.collectedHalalas),
      refundedHalalas: money(row.refundedHalalas),
    })),
  };
}

// GET /admin/statistics/breakdowns
export async function adminBreakdowns(query) {
  const period = await resolvePeriod(query);
  const [byCategory, byBranch] = await Promise.all([
    repo.ticketsByCategory(period.current),
    repo.ticketsByBranch(period.current),
  ]);
  return {
    period: period.view,
    byCategory,
    byBranch: byBranch.map((row) => ({ ...row, collectedHalalas: money(row.collectedHalalas) })),
  };
}

// Completion rate = completed / (completed + timed out) of the tickets the employee FINISHED in the period, as a
// fraction 0..1, or null when they finished nothing (shown as "—", never as 0%).
export function completionRate(completed, timedOut) {
  const finished = completed + timedOut;
  return finished === 0 ? null : completed / finished;
}

// Sorts aggregated rows by a whitelisted key. Nulls (no data) always go last, whatever the order; ties by name.
export function sortEmployees(rows, sort, order) {
  const dir = order === 'asc' ? 1 : -1;
  const byName = (a, b) => a.fullName.localeCompare(b.fullName, 'ar');
  return [...rows].sort((a, b) => {
    const x = a[sort];
    const y = b[sort];
    if (x === y) return byName(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    const diff = typeof x === 'string' ? x.localeCompare(y, 'ar') : x - y;
    return diff === 0 ? byName(a, b) : diff * dir;
  });
}

// GET /admin/statistics/employees
export async function adminEmployees(query) {
  const period = await resolvePeriod(query);
  const rows = await repo.employeePerformance(period.current);
  const employees = rows.map((row) => ({
    id: row.id,
    fullName: row.fullName,
    branchId: row.branchId,
    branchName: row.branchName,
    active: row.active,
    openTickets: row.openTickets,
    capacity: row.capacity,
    completed: row.completed,
    timedOut: row.timedOut,
    avgProcessingSeconds: seconds(row.avgProcessingSeconds),
    completionRate: completionRate(row.completed, row.timedOut),
  }));
  return {
    period: period.view,
    sort: query.sort,
    order: query.order,
    employees: sortEmployees(employees, query.sort, query.order),
  };
}

// GET /staff/statistics/overview. `employeeId` is req.staff.id, passed by the controller: never from the request.
export async function staffOverview(employeeId, query) {
  const period = await resolvePeriod({ period: query.period });
  const row = await repo.employeeOverview(employeeId, period.current);
  return {
    period: period.view,
    completed: row.completed,
    timedOut: row.timedOut,
    avgProcessingSeconds: seconds(row.avgProcessingSeconds),
    open: {
      assigned: row.assigned,
      inProgress: row.inProgress,
      total: row.assigned + row.inProgress,
    },
    awaitingNotification: row.awaitingNotification,
  };
}

// GET /staff/statistics/trends
export async function staffTrends(employeeId, query) {
  const period = await resolvePeriod({ period: query.period });
  const buckets = await repo.employeeCompletedByDay(employeeId, period.current);
  return { period: period.view, granularity: 'day', buckets };
}
