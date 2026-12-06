// The numbers and the reason list of admin ticket actions (T4.8, ADR-037), in one place.

// Why an admin moves a ticket. A code, not free text, so the history can be counted and searched and nobody types a
// customer's details into an event. `OTHER` needs the short note.
export const REASON_CODES = Object.freeze([
  'EMPLOYEE_UNAVAILABLE',
  'WORKLOAD_BALANCE',
  'EMPLOYEE_REQUEST',
  'SPECIALIST_NEEDED',
  'OTHER',
]);

export const NOTE_MAX_LENGTH = 200;

// The list shows at most this many open tickets (every employee holds at most 20, so this is a lot of employees).
export const LIST_LIMIT = 200;

// Per admin, per 15 minutes.
export const READ_LIMIT = 200;
export const ACT_LIMIT = 60;
