// The numbers of the employee ticket screens (T4.6, T4.7, ADR-036), in one place.

// A completed ticket stays on the dashboard this long, so the employee can still open it and notify the customer on
// WhatsApp (ADR-012) after leaving the page. The "not yet notified" reminder list is T5.3.
export const COMPLETED_VISIBLE_HOURS = 24;

// The list never returns more than this. An employee holds at most max_open_tickets (20) open tickets.
export const LIST_LIMIT = 50;

// Per employee, per 15 minutes. The dashboard refreshes every 30 s (30 reads per open tab); actions are deliberate.
export const READ_LIMIT = 300;
export const ACT_LIMIT = 60;
