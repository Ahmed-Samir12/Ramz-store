// Every Moyasar call lives in this one file. Tests replace it with vi.mock, so no test touches the network.
// Only the fields we use leave this file: no card data, no customer data.
// ADR-030: payments are created through PAYMENT INTENTS. The intent locks amount, currency, description and
// callback_url on the server. `metadata` and `given_id` are chosen by the BROWSER at fulfilment, so they are never
// used to link a payment to our row: our payment id travels in the (locked) description instead.
import { config } from '../../config.js';

export class GatewayError extends Error {
  constructor(status, code = 'GATEWAY_ERROR') {
    super(`Moyasar request failed (${status})`); // never the response body: it can hold card details
    this.name = 'GatewayError';
    this.status = status;
    this.code = code;
  }
}

function authorization() {
  return `Basic ${Buffer.from(`${config.moyasar.secretKey}:`).toString('base64')}`;
}

async function request(method, path, body) {
  if (!config.moyasar.enabled) throw new GatewayError(0, 'GATEWAY_DISABLED');
  let res;
  try {
    res = await fetch(`${config.moyasar.apiBase}${path}`, {
      method,
      headers: {
        Authorization: authorization(),
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000), // no retries here: retrying is the caller's decision
    });
  } catch {
    throw new GatewayError(0, 'GATEWAY_UNREACHABLE');
  }
  if (!res.ok) throw new GatewayError(res.status);
  return res.json();
}

// The description ends with OUR payment id (see describePayment in payments.policy.js). Strict: a payment whose
// description does not end in a UUID is treated as not ours (paymentId null), never as an error.
const TRAILING_UUID =
  /([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\s*$/i;

export function paymentIdFromDescription(description) {
  const match = TRAILING_UUID.exec(String(description ?? ''));
  return match ? match[1].toLowerCase() : null;
}

function toPayment(p) {
  // A malformed answer must never look like "paid with another amount" (that would cancel and refund).
  if (
    typeof p?.id !== 'string' ||
    typeof p?.status !== 'string' ||
    typeof p?.currency !== 'string' ||
    !Number.isSafeInteger(p?.amount)
  ) {
    throw new GatewayError(502, 'GATEWAY_BAD_RESPONSE');
  }
  return {
    id: p.id,
    status: p.status, // initiated | paid | failed | authorized | captured | refunded | voided | verified
    amount: p.amount,
    currency: p.currency,
    // Moyasar raises this when money is returned, in full or in part (T4.10). Missing means nothing returned.
    refundedHalalas: Number.isSafeInteger(p.refunded) && p.refunded > 0 ? p.refunded : 0,
    paymentId: paymentIdFromDescription(p.description),
  };
}

// Server side, secret key: approves ONE charge of exactly this amount before any card is collected.
// The browser gets only the client_secret (single use). It expires one hour after creation.
export async function createIntent({ amountHalalas, currency, description, callbackUrl }) {
  const body = await request('POST', '/payment_intents', {
    amount: amountHalalas,
    currency,
    description,
    callback_url: callbackUrl,
  });
  // Trust but verify: Moyasar must have stored exactly what we asked for.
  if (
    !body?.id ||
    typeof body.client_secret !== 'string' ||
    body.amount !== amountHalalas ||
    body.currency !== currency
  ) {
    throw new GatewayError(502, 'GATEWAY_BAD_RESPONSE');
  }
  return { id: body.id, clientSecret: body.client_secret };
}

// null when Moyasar does not know the id (for example a forged ?id= on the return page).
export async function getPayment(gatewayPaymentId) {
  try {
    return toPayment(await request('GET', `/payments/${encodeURIComponent(gatewayPaymentId)}`));
  } catch (err) {
    if (err instanceof GatewayError && err.status === 404) return null;
    throw err;
  }
}

export async function refundPayment(gatewayPaymentId, amountHalalas) {
  return toPayment(
    await request('POST', `/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, {
      amount: amountHalalas,
    }),
  );
}

// READ ONLY, for the reconciliation after a restore (T8.2, scripts/reconcile-moyasar.js). Moyasar lists payments
// newest first, one page at a time. A malformed row fails the whole page: a reconciliation report must not guess.
export async function listPayments(page = 1) {
  const body = await request('GET', `/payments?page=${encodeURIComponent(page)}`);
  if (!Array.isArray(body?.payments)) throw new GatewayError(502, 'GATEWAY_BAD_RESPONSE');
  return {
    payments: body.payments.map((p) => {
      const createdAt = new Date(p?.created_at);
      if (Number.isNaN(createdAt.getTime())) throw new GatewayError(502, 'GATEWAY_BAD_RESPONSE');
      return { ...toPayment(p), createdAt };
    }),
    nextPage: Number.isSafeInteger(body?.meta?.next_page) ? body.meta.next_page : null,
  };
}
