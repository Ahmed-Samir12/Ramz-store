// The anti-abuse numbers of the booking flow (T2.6), in one place so the rules and their tests agree.

// An UNPAID ticket that is older than this is cancelled by the expiry job.
export const UNPAID_TTL_MINUTES = 30;

// At most this many UNPAID tickets for one phone number inside the window above.
export const MAX_UNPAID_PER_PHONE = 5;

// The expiry job runs this often. A ticket can therefore live up to UNPAID_TTL_MINUTES + 1 minute.
export const EXPIRY_JOB_EVERY_MS = 60 * 1000;

// Tickets cancelled per statement, so one run never holds a huge lock set after a long outage.
export const EXPIRY_BATCH_SIZE = 500;
export const EXPIRY_MAX_BATCHES_PER_RUN = 20;

// A ticket whose customer already submitted a card (a PENDING payment with a gateway id) gets this many extra
// minutes before it is cancelled, so a slow 3-D Secure step does not end in cancel-and-refund. After that the
// late payment is still caught (it is refunded automatically, ADR-027).
export const PAYMENT_GRACE_MINUTES = 15;
