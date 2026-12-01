import { UNPAID_TTL_MINUTES } from '../booking/booking.policy.js';

// A payment cannot be STARTED in the last minutes of the unpaid window: the card step needs time.
export const PAYMENT_START_CUTOFF_MINUTES = UNPAID_TTL_MINUTES - 3;

// Reloading the payment page reuses an untouched PENDING payment instead of creating a new row each time.
export const REUSE_PENDING_MINUTES = 10;

// Reconciliation (T3.5): every 5 minutes, PENDING payments older than 10 minutes, at most 20 per run.
export const RECONCILE_EVERY_MS = 5 * 60 * 1000;
export const RECONCILE_AFTER_MINUTES = 10;
export const RECONCILE_BATCH = 20;
