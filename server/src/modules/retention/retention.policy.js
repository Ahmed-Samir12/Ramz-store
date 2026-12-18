// Review S3 (ADR-042): how long personal data is kept. Product decision of 2026-12-07 ("Defaults I propose"). Change
// a period here, in one place, and record the change in ADR-042. A privacy notice, if one is published, must say the same.

// Finished emails (SENT or FAILED): the address and the template data (name, ticket code) are blanked after this.
export const EMAIL_DATA_DAYS = 30;

// Webhook dedupe rows (Moyasar, Resend) are deleted after this. Both providers stop retrying long before.
export const WEBHOOK_EVENT_DAYS = 90;

// Closed tickets (COMPLETED, REFUNDED, CANCELLED): the customer's name, phone, email and answers are removed this long
// after the ticket was created. Open tickets and tickets with money still moving (TIMED_OUT, REFUND_*) are never touched.
// The same period applies to monthly package agreements that ended (EXPIRED, CANCELLED; plan decision Q15, T8.4).
export const TICKET_DATA_MONTHS = 24;

// ADR-066: customer service requests (name, phone, description) are anonymized this long after they were SENT,
// whatever their status. Reuses the 24-month period of tickets; the owner and the lawyer may choose a shorter one (a
// request needs the phone only until the customer is told). Kept: reference, group, requested service name, status,
// the created service and the audit trail.
export const SERVICE_REQUEST_DATA_MONTHS = 24;

// Kept on purpose: audit_log (who did what, needed for disputes).

// Work is done in short statements of BATCH_SIZE rows, so no statement holds locks for long, and at most
// MAX_BATCHES_PER_RUN per table per run, so the first run on a large backlog does not run for minutes.
export const BATCH_SIZE = 500;
export const MAX_BATCHES_PER_RUN = 20;

// Hourly, not nightly: a job's first run is one interval after the process starts (jobs/runner.js), so a 24-hour
// interval would never run on a server that is redeployed every day.
export const RETENTION_EVERY_MS = 60 * 60 * 1000;
