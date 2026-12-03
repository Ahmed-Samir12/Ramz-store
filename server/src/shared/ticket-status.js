// Status lists used by more than one module. The partial indexes in the init migration hard-code the same lists
// (tickets_open_due_idx, tickets_employee_open_idx): change both together.

// "Open work": an employee is working on it or about to.
export const OPEN_TICKET_STATUSES = Object.freeze(['ASSIGNED', 'IN_PROGRESS']);

// Paid and not finished: still belongs to a branch (used to block deactivating a branch).
export const UNFINISHED_PAID_STATUSES = Object.freeze(['PAID_UNASSIGNED', ...OPEN_TICKET_STATUSES]);
