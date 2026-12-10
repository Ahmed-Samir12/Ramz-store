// A fake Moyasar API for the load test only (T8.5, ADR-056). Runs in its own container on a private Docker network
// as http://fake-moyasar.test:8080 (the app accepts only .test hosts for MOYASAR_API_BASE). No dependencies.
// It answers the calls our server makes, with the same shapes as the real API:
//   POST /v1/payment_intents          -> { id, client_secret, amount, currency }
//   GET  /v1/payments/:id             -> { id, status, amount, currency, description, refunded }
//   POST /v1/payments/:id/refund      -> the payment, refunded
//   GET  /v1/payments?page=N          -> { payments: [], meta: { next_page: null } }
// and one call the load script makes in place of the customer's card form:
//   POST /test/intents/:intentId/pay  -> { id } (a paid payment for that intent, as Moyasar would create)
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const intents = new Map();
const payments = new Map();
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data ? JSON.parse(data) : {}));
  });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://fake');
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (req.method === 'POST' && url.pathname === '/v1/payment_intents') {
      const body = await readBody(req);
      const intent = {
        id: randomUUID(),
        client_secret: `cs_${randomUUID()}`,
        amount: body.amount,
        currency: body.currency,
        description: body.description,
      };
      intents.set(intent.id, intent);
      return json(res, 201, intent);
    }
    if (
      req.method === 'POST' &&
      parts[0] === 'test' &&
      parts[1] === 'intents' &&
      parts[3] === 'pay'
    ) {
      const intent = intents.get(parts[2]);
      if (!intent) return json(res, 404, { message: 'no such intent' });
      const payment = {
        id: randomUUID(),
        status: 'paid',
        amount: intent.amount,
        currency: intent.currency,
        description: intent.description, // ends with OUR payment id, as with the real API
        refunded: 0,
      };
      payments.set(payment.id, payment);
      return json(res, 201, { id: payment.id });
    }
    if (req.method === 'GET' && parts[0] === 'v1' && parts[1] === 'payments' && parts[2]) {
      const payment = payments.get(parts[2]);
      return payment ? json(res, 200, payment) : json(res, 404, { message: 'not found' });
    }
    if (req.method === 'POST' && parts[1] === 'payments' && parts[3] === 'refund') {
      const payment = payments.get(parts[2]);
      if (!payment) return json(res, 404, { message: 'not found' });
      payment.status = 'refunded';
      payment.refunded = payment.amount;
      return json(res, 200, payment);
    }
    if (req.method === 'GET' && url.pathname === '/v1/payments') {
      return json(res, 200, { payments: [], meta: { next_page: null } });
    }
    return json(res, 404, { message: 'not faked' });
  } catch {
    return json(res, 500, { message: 'fake error' });
  }
}).listen(8080, () => console.log('fake moyasar on :8080'));
