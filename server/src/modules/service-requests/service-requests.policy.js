// Customer service requests (ADR-066). Every number in one place; the migration's CHECK constraints use the same
// lengths, so a value the API accepts always fits the table.

export const NAME_MIN = 2;
export const NAME_MAX = 80;
export const REQUESTED_NAME_MIN = 2;
export const REQUESTED_NAME_MAX = 120;
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 1000;
export const REJECT_REASON_MAX = 500;

// Per IP, every submission counts. A real customer asks for one or two missing services, rarely more.
export const SUBMIT_LIMIT_PER_IP = 5;
export const SUBMIT_WINDOW_MS = 60 * 60 * 1000;

// Per phone: at most this many requests still waiting (PENDING or IN_REVIEW) created in the window. A soft limit (two
// requests at the same instant can both pass); the per-IP limiter bounds that.
export const MAX_OPEN_PER_PHONE = 3;
export const OPEN_PER_PHONE_WINDOW_HOURS = 24;

// The same customer asking for the same service in the same category while the first request is still waiting is a
// duplicate (a double submit from two tabs, or an impatient resend). Answered 409, nothing new is stored.
export const OPEN_STATUSES = Object.freeze(['PENDING', 'IN_REVIEW']);

// A request can become a service, or be rejected, only while it is still open.
export const DECIDABLE_STATUSES = OPEN_STATUSES;

// Admin pages and limits (per admin, 15-minute window, as the other admin modules).
export const ADMIN_LIST_SIZE = 100;
export const ADMIN_READ_LIMIT = 300;
export const ADMIN_ACT_LIMIT = 120;

// Opaque public reference attempts before giving up (the space is 31^8, a collision is practically never seen).
export const MAX_REF_ATTEMPTS = 5;
