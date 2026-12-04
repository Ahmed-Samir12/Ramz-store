import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({ handleWebhook: vi.fn() }));
vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/payments/payments.service.js', () => service);

const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { tokensMatch } = await import('../src/modules/payments/payments.controller.js');

const event = (over = {}) => ({
  id: 'evt-1',
  type: 'payment_paid',
  secret_token: config.moyasar.webhookSecret,
  live: false,
  data: { id: '8f2c1d4e-7a3b-4c9d-8e1f-2a3b4c5d6e7f', status: 'paid', amount: 500 },
  ...over,
});
const post = (body) => request(createApp()).post('/webhooks/moyasar').send(body);

beforeEach(() => vi.resetAllMocks()); // clears calls AND implementations, so one test's mock cannot leak into the next

describe('POST /webhooks/moyasar', () => {
  it('needs no CSRF token, and processes a valid event', async () => {
    const res = await post(event());
    expect(res.status).toBe(200);
    expect(service.handleWebhook).toHaveBeenCalledWith({
      eventId: 'evt-1',
      type: 'payment_paid',
      gatewayPaymentId: '8f2c1d4e-7a3b-4c9d-8e1f-2a3b4c5d6e7f',
    });
  });

  it('refuses a wrong token with 401 and does nothing', async () => {
    const res = await post(event({ secret_token: 'wrong' }));
    expect(res.status).toBe(401);
    expect(service.handleWebhook).not.toHaveBeenCalled();
  });

  it('ignores events of the other mode and non-payment events', async () => {
    expect((await post(event({ live: true }))).status).toBe(200);
    expect((await post(event({ type: 'card_auth_failed' }))).status).toBe(200);
    expect(service.handleWebhook).not.toHaveBeenCalled();
  });

  it('answers 500 when processing fails, so Moyasar retries', async () => {
    service.handleWebhook.mockRejectedValueOnce(new Error('db down'));
    expect((await post(event())).status).toBe(500);
  });

  it('accepts a body larger than the global 20 KB limit', async () => {
    const res = await post(event({ padding: 'x'.repeat(30_000) }));
    expect(res.status).toBe(200);
  });

  it('compares tokens in constant time, whatever their length', () => {
    expect(tokensMatch('abc', 'abc')).toBe(true);
    expect(tokensMatch('abc', 'abcd')).toBe(false);
    expect(tokensMatch(undefined, 'abc')).toBe(false);
  });

  it('answers a verification event that carries no payment, without processing it', async () => {
    const res = await post({
      id: 'evt-v',
      type: 'webhook_verification',
      secret_token: config.moyasar.webhookSecret,
    });
    expect(res.status).toBe(200);
    expect(service.handleWebhook).not.toHaveBeenCalled();
  });

  it('ignores a payment event whose id is not a GUID, with 200 and no processing', async () => {
    const res = await post(event({ data: { id: '../../admin' } }));
    expect(res.status).toBe(200);
    expect(service.handleWebhook).not.toHaveBeenCalled();
  });
});
