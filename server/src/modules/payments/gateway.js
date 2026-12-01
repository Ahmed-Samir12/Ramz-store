// Every Moyasar call lives in this one file. Tests replace it with vi.mock, so no test touches the network.
// Only the fields we use leave this file: no card data, no customer data.
// Verified against docs.moyasar.com (2026-12): Basic auth with the secret key, GET /payments/:id, amounts in halalas.
// VERIFY before relying on it: the metadata filter of the list endpoint (findPaymentByLocalId) and the refund body.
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

// paymentId = OUR payments.id, sent to Moyasar as metadata.payment_id when the form was created.
function toPayment(p) {
  return {
    id: p.id,
    status: p.status, // initiated | paid | failed | authorized | captured | refunded | voided | verified
    amount: p.amount,
    currency: p.currency,
    paymentId: p.metadata?.payment_id ?? null,
  };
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

// For a local payment whose browser never told us the gateway id. Prefers a paid one if there are several.
export async function findPaymentByLocalId(paymentId) {
  const query = new URLSearchParams({ 'metadata[payment_id]': paymentId });
  const body = await request('GET', `/payments?${query}`);
  const found = (body?.payments ?? []).map(toPayment).filter((p) => p.paymentId === paymentId);
  return found.find((p) => p.status === 'paid') ?? found[0] ?? null;
}

// Used by the refund worker (T4.10). The worker must call getPayment first: Moyasar has no idempotency key for refunds.
export async function refundPayment(gatewayPaymentId, amountHalalas) {
  return toPayment(
    await request('POST', `/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, {
      amount: amountHalalas,
    }),
  );
}
