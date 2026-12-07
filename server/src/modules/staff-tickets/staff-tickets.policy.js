// The numbers of the employee ticket screens (T4.6, T4.7, ADR-036), in one place.

// A completed AND notified ticket stays on the dashboard this long. A completed ticket whose customer was not notified
// stays until it is (T5.3 reminder, ADR-012).
export const COMPLETED_VISIBLE_HOURS = 24;

// The list never returns more than this. An employee holds at most max_open_tickets (20) open tickets, so at least 30
// places are left for the reminders, which come before the notified ones.
export const LIST_LIMIT = 50;

// Per employee, per 15 minutes. The dashboard refreshes every 30 s (30 reads per open tab); actions are deliberate.
export const READ_LIMIT = 300;
export const ACT_LIMIT = 60;
