// The numbers of the assignment service (ADR-009, ADR-031), in one place.

// An employee is "online" when the last heartbeat is newer than this. T4.2 and T4.3 must use the same constant.
export const ONLINE_WINDOW_SECONDS = 180;

// First argument of pg_advisory_xact_lock(int, int): keeps our locks apart from any other advisory lock user.
export const ASSIGNMENT_LOCK_NAMESPACE = 4401;

// A transaction waiting for the branch lock (or an employee row) gives up after this, so waiters cannot pile up
// and use every connection of the pool (max 10).
export const LOCK_TIMEOUT_MS = 5000;

// How many ranked employees are tried before giving up on one ticket.
export const CANDIDATES_TO_TRY = 10;

// One run never assigns more than this (a backlog is finished by the next trigger or the job).
export const MAX_ASSIGNMENTS_PER_RUN = 200;

export const DRAIN_EVERY_MS = 60 * 1000;
