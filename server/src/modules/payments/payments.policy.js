import { UNPAID_TTL_MINUTES } from '../booking/booking.policy.js';

// A payment cannot be STARTED in the last minutes of the unpaid window: the card step needs time.
export const PAYMENT_START_CUTOFF_MINUTES = UNPAID_TTL_MINUTES - 3;

// ADR-030: every click on "pay" makes one intent and one payment row (a decline consumes the intent).
// A ticket may therefore have at most this many attempts.
export const MAX_PAYMENT_ATTEMPTS_PER_TICKET = 5;

// Our payment id is the LAST thing in the description: the intent locks it, the browser cannot change it.
export const describePayment = (publicCode, paymentId) => `طلب ${publicCode} | ${paymentId}`;

// Reconciliation (T3.5): every 5 minutes, PENDING payments (that have a gateway id) older than 10 minutes.
export const RECONCILE_EVERY_MS = 5 * 60 * 1000;
export const RECONCILE_AFTER_MINUTES = 10;
export const RECONCILE_BATCH = 20;

// Card networks accepted by the Moyasar form (ADR-064). mada is a network of the `creditcard` method, not a method of
// its own; amex and unionpay are not offered (not requested by the business).
export const SUPPORTED_CARD_NETWORKS = Object.freeze(['mada', 'visa', 'mastercard']);
