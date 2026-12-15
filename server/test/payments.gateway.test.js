import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createIntent,
  getPayment,
  paymentIdFromDescription,
  refundPayment,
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

  it('reports how much Moyasar has already returned (0 when the field is missing)', async () => {
    reply({ id: 'p1', status: 'paid', amount: 500, currency: 'SAR', refunded: 200 });
    expect((await getPayment('p1')).refundedHalalas).toBe(200);
    reply({ id: 'p2', status: 'paid', amount: 500, currency: 'SAR' });
    expect((await getPayment('p2')).refundedHalalas).toBe(0);
    reply({ id: 'p3', status: 'paid', amount: 500, currency: 'SAR', refunded: 'lots' });
    expect((await getPayment('p3')).refundedHalalas).toBe(0);
  });

  it('refunds with the secret key, for the given amount only, and returns the payment', async () => {
    reply({ id: 'p1', status: 'refunded', amount: 500, currency: 'SAR', refunded: 500 });
    const result = await refundPayment('p1', 500);
    expect(result).toMatchObject({ id: 'p1', status: 'refunded', refundedHalalas: 500 });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toMatch(/\/payments\/p1\/refund$/);
    expect(options.method).toBe('POST');
    expect(options.headers.Authorization).toMatch(/^Basic /);
    expect(JSON.parse(options.body)).toEqual({ amount: 500 });
  });
});

// ADR-064: Apple Pay, STC Pay and mada payments are read exactly like card payments. The method never decides
// anything: settle() sees the same fields (status, amount, currency, our payment id) whatever the source, and no
// source detail (card digits, Apple Pay token, STC Pay mobile) leaves gateway.js.
describe('every enabled method maps to the same internal payment', () => {
  const base = { id: 'pay-x', status: 'paid', amount: 500, currency: 'SAR', refunded: 0 };
  const description = `طلب RZ-ABCD2345 | ${ID}`;
  const sources = {
    mada: {
      type: 'creditcard',
      company: 'mada',
      name: 'Test Card',
      number: '4201-32XX-XXXX-1010',
      gateway_id: 'moyasar_cc_x',
      token: 'token_card_secret_like',
    },
    applepay: {
      type: 'applepay',
      company: 'visa',
      name: null,
      number: '4111-11XX-XXXX-1111',
      gateway_id: 'moyasar_ap_x',
      token: 'apple-pay-device-token-like',
    },
    stcpay: {
      type: 'stcpay',
      mobile: '0512345678',
      reference_number: 'ref-1',
      branch: '1',
      cashier: '1',
      transaction_url: 'https://api.moyasar.com/v1/stc_pays/x/proceed?otp_token=abc',
      message: 'Paid',
    },
  };

  it.each(Object.keys(sources))(
    '%s: same fields, our payment id, no source detail',
    async (name) => {
      reply({ ...base, description, source: sources[name] });
      const payment = await getPayment('pay-x');
      expect(payment).toEqual({
        id: 'pay-x',
        status: 'paid',
        amount: 500,
        currency: 'SAR',
        refundedHalalas: 0,
        paymentId: ID,
      });
      const text = JSON.stringify(payment);
      for (const secret of ['0512345678', 'token', '4201', 'otp_token', 'transaction_url']) {
        expect(text).not.toContain(secret);
      }
    },
  );

  it.each(['initiated', 'failed'])(
    'an STC Pay payment that is %s keeps that status',
    async (status) => {
      reply({ ...base, status, description, source: { ...sources.stcpay, message: null } });
      expect((await getPayment('pay-x')).status).toBe(status);
    },
  );
});
