// The numbers of the "customer notified" reminders and report (T5.3, ADR-012, ADR-039), in one place.

// A completed ticket whose customer was not told this long after completion is shown as late (red) on the employee
// dashboard and in the admin report (product decision 8, 2026-12-07).
export const NOTIFY_LATE_MINUTES = 30;

// The admin report looks at tickets completed in the last N days, or (ADR-062) in a custom range of Riyadh calendar
// days, `to` inclusive, at most REPORT_MAX_DAYS long.
export const REPORT_DEFAULT_DAYS = 30;
export const REPORT_MAX_DAYS = 90;

// Same zone as the statistics reports (statistics.policy.js); repeated here so tickets does not import statistics.
export const REPORT_TIMEZONE = 'Asia/Riyadh';

// The oldest outstanding (completed, not notified) tickets listed in the report. The count is always exact.
export const OUTSTANDING_LIMIT = 20;
