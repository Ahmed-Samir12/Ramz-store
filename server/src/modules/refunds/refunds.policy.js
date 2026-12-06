// The numbers and the one decision rule of the refund worker (T4.10, ADR-008, ADR-034), in one place.

// How often the job looks for due refunds.
export const REFUND_EVERY_MS = 60 * 1000;

// Refunds handled per run. Each one can make two Moyasar calls (10 s timeout each), so a run stays bounded.
export const REFUNDS_PER_RUN = 10;

// A refund that is picked up is "leased": its next_attempt_at is pushed this far BEFORE Moyasar is called.
// If the process dies mid-call, nobody else touches the row until the lease ends. Must be far longer than
// two gateway calls (2 x 10 s).
export const LEASE_MINUTES = 10;

// Attempts are counted when a refund is picked up (so a crash counts too). After this many, a human decides.
export const MAX_ATTEMPTS = 6;

// Wait after a failed attempt: 10, 20, 40, 80, 160 minutes (capped at 6 hours).
export function backoffMinutes(attempts) {
  return Math.min(10 * 2 ** (Math.max(attempts, 1) - 1), 6 * 60);
}

// What to do, given what Moyasar says about the payment and the refund row. Pure: no database, no network.
//   'done'   Moyasar already shows this money as returned. Record it, do NOT call refund again.
//   'refund' Safe to ask Moyasar for the refund.
//   { stop: CODE } Needs a human: retrying cannot help (or could pay out twice).
// `gp` is the payment as gateway.getPayment() returns it.
export function judge(gp, amountHalalas) {
  if (gp.currency !== 'SAR') return { stop: 'GATEWAY_CURRENCY_NOT_SAR' };
  if (gp.status === 'refunded' || gp.refundedHalalas >= amountHalalas) return 'done';
  // Part of the money was already returned (a dashboard refund): paying the full amount again would overpay.
  if (gp.refundedHalalas > 0) return { stop: 'GATEWAY_PARTLY_REFUNDED' };
  if (amountHalalas > gp.amount) return { stop: 'REFUND_EXCEEDS_CHARGE' };
  if (gp.status === 'paid' || gp.status === 'captured') return 'refund';
  return { stop: `GATEWAY_STATUS_${String(gp.status).toUpperCase()}`.slice(0, 60) };
}

// The admin queue lists at most this many rows per group (a longer queue is itself the alarm).
export const QUEUE_LIMIT = 200;
