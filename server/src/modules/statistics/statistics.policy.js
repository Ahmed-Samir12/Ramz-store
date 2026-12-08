// M7 statistics (ADR-045, docs/plans/m7-statistics-plan.md). Every rule that decides WHAT a number means lives here,
// so the repository, the service and the docs can point at one place.

// Business reporting timezone. Saudi Arabia has no daylight saving time (UTC+3 all year), but the name is used, not
// the offset, so Postgres does the conversion. API timestamps stay ISO UTC; day, week and month buckets are Riyadh.
export const REPORT_TIMEZONE = 'Asia/Riyadh';

// Preset periods: the last N Riyadh calendar days INCLUDING today, as [from, to) where `to` is the next Riyadh
// midnight. Adjacent periods never share a row (inclusive start, exclusive end).
export const PERIOD_DAYS = Object.freeze({ '7d': 7, '30d': 30, '90d': 90 });
export const PERIOD_KEYS = Object.freeze(Object.keys(PERIOD_DAYS));
export const DEFAULT_PERIOD = '30d';

// A custom range (admin only) covers at most this many days (build guide T7.1).
export const MAX_CUSTOM_DAYS = 366;

// Chart buckets. Weeks start on SUNDAY (the Saudi business week), months on the 1st, both in Riyadh time.
// The value is the interval generate_series steps by; it is passed as a bound parameter, never spliced into SQL.
export const GRANULARITY_STEP = Object.freeze({ day: '1 day', week: '1 week', month: '1 month' });
export const GRANULARITIES = Object.freeze(Object.keys(GRANULARITY_STEP));

// Ticket status groups, from the real TicketStatus enum. Kept explicit so nobody assumes "not completed = open".
//   OPEN (snapshot "now", not tied to the period): paid and not finished.
//   Everything else is counted by WHEN it happened (paid_at, completed_at, timed_out_at), not by today's status.
export const OPEN_STATUSES = Object.freeze(['PAID_UNASSIGNED', 'ASSIGNED', 'IN_PROGRESS']);

// The columns the employee performance table can be sorted by. A whitelist: the client sends one of these names and
// the service sorts the already aggregated rows. Nothing from the request reaches SQL.
export const EMPLOYEE_SORT_KEYS = Object.freeze([
  'fullName',
  'openTickets',
  'completed',
  'timedOut',
  'avgProcessingSeconds',
  'completionRate',
]);

// Requests per logged-in staff member per 15 minutes. A dashboard load is 4 admin calls; a refresh every 5 minutes is
// about 12 per 15 minutes, so these leave room for period changes without letting a script hammer the aggregates.
export const ADMIN_READ_LIMIT = 200;
export const STAFF_READ_LIMIT = 120;
