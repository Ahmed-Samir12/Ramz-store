// The numbers and the decision rules of the email outbox worker (T5.4, ADR-014, ADR-040), in one place. Pure.

// How often the job looks for due emails, and how many it sends per run (one at a time). 25 per 30 s is under one
// request per second per instance, far below Resend's default limit of 10 per second per team.
export const EMAIL_EVERY_MS = 30 * 1000;
export const EMAILS_PER_RUN = 25;

// A claimed row is "leased": next_attempt_at is pushed this far BEFORE the provider is called. If the process dies
// mid-call, nobody touches the row until the lease ends. Far longer than one call (10 s timeout).
export const LEASE_MINUTES = 5;
export const SEND_TIMEOUT_MS = 10 * 1000;

// Attempts are counted when a row is claimed (a crash counts too). After this many, the row is FAILED.
export const MAX_ATTEMPTS = 12;

// Wait after a failed attempt: 1, 2, 4, 8, 16, 32, 64 minutes, then 120 minutes. The 12th attempt comes about 10 hours
// after the first (plus at most a 2-hour retry-after per step), always inside Resend's 24-hour idempotency window:
// a retry after an unknown outcome can never send a second email (ADR-040).
export const MAX_BACKOFF_MINUTES = 120;
export function backoffMinutes(attempts) {
  return Math.min(2 ** (Math.max(attempts, 1) - 1), MAX_BACKOFF_MINUTES);
}

// The wait after a failure: the backoff, or the provider's Retry-After when it asks for longer (capped).
export function retryDelayMinutes(attempts, retryAfterSeconds) {
  const asked = Number.isFinite(retryAfterSeconds) ? Math.ceil(retryAfterSeconds / 60) : 0;
  return Math.min(Math.max(backoffMinutes(attempts), asked), MAX_BACKOFF_MINUTES);
}

// Product decision 3 (2026-12-07): a booking confirmation that could not be sent within this time is not sent at
// all (it would arrive after the work is done, or after a timeout notice). Timeout and refund notices have no age
// limit.
// ADR-047: a staff email confirmation older than its link (24 hours) is useless, so it is not sent either.
export const STALE_HOURS = Object.freeze({ BOOKING_CONFIRMED: 24, STAFF_EMAIL_CONFIRM: 24 });

// One key per logical email, the same for every attempt: Resend returns the first answer for a repeated key and sends
// nothing (keys are kept 24 hours, at most 256 characters).
export const idempotencyKey = (outboxId) => `ramz-email-${outboxId}`;

// What a provider failure means for the row:
//   'transient'   retry later; the run stops (the provider is unwell: do not hammer it)
//   'config'      our key or domain is wrong: retry later, run stops, error log (it affects every row)
//   'permanent'   this email can never be sent as it is: FAILED for a human
//   'idempotency' the key was already used with a different body (a template changed between two attempts): the
//                 first request was processed, so a resend could duplicate. FAILED for a human.
// Sources: https://resend.com/docs/api-reference/errors and .../dashboard/emails/idempotency-keys (read 2026-12-07).
export function classify({ status, name }) {
  if (!status) return 'transient'; // network error, timeout, DNS: the outcome is unknown, the key makes a retry safe
  if (status === 409) {
    return name === 'invalid_idempotent_request' ? 'idempotency' : 'transient'; // concurrent_idempotent_requests, resource_locked
  }
  if (status === 429 || status >= 500) return 'transient';
  if (status === 401 || status === 403) return 'config';
  return 'permanent'; // 400, 404, 405, 422 and anything else
}

// The code stored in last_error_code and logged. Never the response body (it can repeat the address).
export function errorCode({ status, name }) {
  const base = status ? `HTTP_${status}` : 'NETWORK';
  const suffix =
    typeof name === 'string' && /^[a-z_]{1,40}$/.test(name) ? `_${name.toUpperCase()}` : '';
  return `${base}${suffix}`.slice(0, 60);
}
