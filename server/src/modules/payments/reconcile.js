// After a database restore (T8.2, ADR-053): payments made after the backup exist at Moyasar but not here, or here with
// an older status. This compares the two and lists every difference for a person to handle. It NEVER changes
// anything, here or at Moyasar: money decisions after a disaster are made by a human with the list in hand.
import * as gateway from './gateway.js';

// Moyasar status -> the status our row should have.
const EXPECTED = {
  paid: 'PAID',
  captured: 'PAID',
  refunded: 'REFUNDED',
  failed: 'FAILED',
  voided: 'FAILED',
  initiated: 'PENDING',
  authorized: 'PENDING',
  verified: 'PENDING',
};
const MONEY_TAKEN = new Set(['paid', 'captured', 'refunded']);

// remote: payments from Moyasar. local: our rows { id, gatewayId, status, publicCode } that match by gateway id or by
// our payment id (from the locked description). Returns one line per remote payment.
export function compare(remote, local) {
  const byGatewayId = new Map(local.filter((r) => r.gatewayId).map((r) => [r.gatewayId, r]));
  const byId = new Map(local.map((r) => [r.id, r]));
  return remote.map((p) => {
    const row = byGatewayId.get(p.id) ?? (p.paymentId ? byId.get(p.paymentId) : undefined);
    const expected = EXPECTED[p.status] ?? 'UNKNOWN';
    let kind;
    if (!p.paymentId && !row) kind = 'NOT_OURS';
    else if (!row) kind = MONEY_TAKEN.has(p.status) ? 'MISSING_HERE_MONEY_TAKEN' : 'MISSING_HERE';
    else if (p.refundedHalalas > 0 && p.refundedHalalas < p.amount) kind = 'PARTLY_REFUNDED';
    else kind = row.status === expected ? 'OK' : 'STATUS_DIFFERS';
    return {
      kind,
      gatewayId: p.id,
      createdAt: p.createdAt,
      amount: p.amount,
      currency: p.currency,
      moyasarStatus: p.status,
      ourStatus: row?.status ?? null,
      publicCode: row?.publicCode ?? null,
    };
  });
}

// Every Moyasar payment created at or after `since` (newest first, stops at the first older page). `complete` is false
// when the page limit was reached first: the report must then say it is incomplete.
export async function remoteSince(since, { list = gateway.listPayments, maxPages = 200 } = {}) {
  const found = [];
  let page = 1;
  while (page) {
    if (page > maxPages) return { payments: found, complete: false };
    const { payments, nextPage } = await list(page);
    for (const p of payments) if (p.createdAt >= since) found.push(p);
    if (payments.length === 0 || payments.at(-1).createdAt < since) break;
    page = nextPage;
  }
  return { payments: found, complete: true };
}
