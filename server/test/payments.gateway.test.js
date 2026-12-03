import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createIntent,
  getPayment,
  paymentIdFromDescription,
} from '../src/modules/payments/gateway.js';

const ID = '8f2c1d4e-7a3b-4c9d-8e1f-2a3b4c5d6e7f';
const reply = (body, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe('paymentIdFromDescription', () => {
  it('reads our payment id from the end of the description', () => {
    expect(paymentIdFromDescription(`طلب RZ-ABCD2345 | ${ID}`)).toBe(ID);
    expect(paymentIdFromDescription(`x | ${ID.toUpperCase()}`)).toBe(ID);
  });

  it('answers null for anything that does not end in a UUID (never throws)', () => {
    for (const text of [
      undefined,
      null,
      '',
      'order 5',
      `${ID} extra`,
      "'; DROP TABLE payments;--",
    ]) {
      expect(paymentIdFromDescription(text)).toBeNull();
    }
  });
});

describe('gateway', () => {
  it('links a payment through the locked description and ignores browser metadata', async () => {
    reply({
      id: 'pay-1',
      status: 'paid',
      amount: 500,
      currency: 'SAR',
      description: `طلب RZ-ABCD2345 | ${ID}`,
      metadata: { payment_id: 'not-a-uuid-and-not-ours' },
    });
    expect((await getPayment('pay-1')).paymentId).toBe(ID);
  });

  it('a payment without our id in its description is "not ours"', async () => {
    reply({ id: 'p', status: 'paid', amount: 1, currency: 'SAR', metadata: { payment_id: ID } });
    expect((await getPayment('p')).paymentId).toBeNull();
  });

  it('creates an intent with the secret key and returns only the id and the client secret', async () => {
    reply({
      id: 'int-1',
      amount: 500,
      currency: 'SAR',
      client_secret: 'pi_secret_abc',
      status: 'created',
    });
    const intent = await createIntent({
      amountHalalas: 500,
      currency: 'SAR',
      description: `d | ${ID}`,
      callbackUrl: 'https://example.sa/pay/RZ-ABCD2345/return',
    });
    expect(intent).toEqual({ id: 'int-1', clientSecret: 'pi_secret_abc' });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toMatch(/\/payment_intents$/);
    expect(options.headers.Authorization).toMatch(/^Basic /);
    expect(JSON.parse(options.body)).toMatchObject({ amount: 500, currency: 'SAR' });
  });

  it('refuses an intent whose stored amount is not the requested one', async () => {
    reply({ id: 'int-1', amount: 100, currency: 'SAR', client_secret: 'pi_secret_abc' });
    await expect(
      createIntent({
        amountHalalas: 500,
        currency: 'SAR',
        description: 'd',
        callbackUrl: 'https://x.sa',
      }),
    ).rejects.toMatchObject({ code: 'GATEWAY_BAD_RESPONSE' });
  });
});
