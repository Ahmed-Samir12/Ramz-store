import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi } from '../test/fakeApi.js';
import { enabledMethods, PaymentForm } from './PaymentForm.jsx';

// ADR-064. The real Moyasar form needs a browser and the network: here it is replaced by a spy that records the
// configuration the page gives it. What a real payment does (Apple Pay sheet, STC Pay OTP, 3-D Secure) is checked by
// hand on real devices (docs/runbook.md, payment methods checklist), never claimed by these tests.
const moyasar = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('moyasar-payment-form', () => ({ default: moyasar }));
vi.mock('moyasar-payment-form/dist/moyasar.css', () => ({}));

const ID = '8f2c1d4e-7a3b-4c9d-8e1f-2a3b4c5d6e7f';
const form = (over = {}) => ({
  publishableKey: 'pk_test_abc',
  amountHalalas: 500,
  currency: 'SAR',
  callbackUrl: 'http://localhost:5173/pay/RZ-ABCD2345/return',
  methods: ['creditcard'],
  supportedNetworks: ['mada', 'visa', 'mastercard'],
  applePay: null,
  ...over,
});

async function renderForm(f) {
  render(<PaymentForm form={f} publicCode="RZ-ABCD2345" />);
  await waitFor(() => expect(moyasar.init).toHaveBeenCalled());
  return moyasar.init.mock.calls.at(-1)[0];
}

beforeEach(() => moyasar.init.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe('PaymentForm configuration', () => {
  it('cards only by default: mada is a network of creditcard, intents on, no Apple Pay block', async () => {
    fakeApi();
    const config = await renderForm(form());
    expect(config).toMatchObject({
      methods: ['creditcard'],
      supported_networks: ['mada', 'visa', 'mastercard'],
      use_payment_intent: true,
      language: 'ar',
      publishable_api_key: 'pk_test_abc',
    });
    expect(config).not.toHaveProperty('apple_pay');
    expect(JSON.stringify({ ...config, element: null })).not.toContain('sk_');
  });

  it('Apple Pay and STC Pay when the server enables them, with the Saudi Apple Pay settings', async () => {
    fakeApi();
    const config = await renderForm(
      form({
        methods: ['applepay', 'stcpay', 'creditcard'],
        applePay: { label: 'Ramz', country: 'SA' },
      }),
    );
    expect(config.methods).toEqual(['applepay', 'stcpay', 'creditcard']);
    expect(config.apple_pay).toEqual({
      country: 'SA',
      label: 'Ramz',
      validate_merchant_url: 'https://api.moyasar.com/v1/applepay/initiate',
      supported_countries: ['SA'],
    });
  });

  it('never configures a method the page does not know, nor Apple Pay without its label', () => {
    expect(enabledMethods(form({ methods: ['creditcard', 'samsungpay', 'mada'] }))).toEqual([
      'creditcard',
    ]);
    expect(enabledMethods(form({ methods: ['applepay', 'stcpay'], applePay: null }))).toEqual([
      'stcpay',
    ]);
  });

  it('shows a clear message instead of an empty form when no usable method is left', async () => {
    fakeApi();
    render(<PaymentForm form={form({ methods: ['samsungpay'] })} publicCode="RZ-ABCD2345" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر تحميل نموذج الدفع');
    expect(moyasar.init).not.toHaveBeenCalled();
  });

  it('shows a clear message when the form cannot start', async () => {
    fakeApi();
    const spy = moyasar.init;
    moyasar.init = () => {
      throw new Error('bad config');
    };
    try {
      render(<PaymentForm form={form()} publicCode="RZ-ABCD2345" />);
      expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر تحميل نموذج الدفع');
    } finally {
      moyasar.init = spy;
    }
  });
});

describe('PaymentForm payment start', () => {
  it('asks the server for a new intent and hands only its id and client secret to the form', async () => {
    const server = fakeApi({
      'POST /payments/intent': { paymentId: ID, intentId: 'int-1', clientSecret: 'cs-1' },
    });
    const config = await renderForm(form());
    await expect(config.on_initiating()).resolves.toEqual({
      payment_intent: { id: 'int-1', client_secret: 'cs-1' },
    });
    expect(server.calls.find((c) => c.path === '/payments/intent').body).toEqual({
      publicCode: 'RZ-ABCD2345',
    });
  });

  it('a double tap starts one intent only (a second start while the first runs is refused)', async () => {
    let release;
    const server = fakeApi({
      'POST /payments/intent': () =>
        new Promise((resolve) => {
          release = () => resolve({ paymentId: ID, intentId: 'int-1', clientSecret: 'cs-1' });
        }),
    });
    const config = await renderForm(form());
    const first = config.on_initiating();
    await expect(config.on_initiating()).resolves.toBe(false);
    await waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await first;
    expect(server.calls.filter((c) => c.path === '/payments/intent')).toHaveLength(1);
  });

  it('a refused start stops the form and explains why in Arabic (no gateway text)', async () => {
    fakeApi({
      'POST /payments/intent': [
        429,
        { error: { code: 'TOO_MANY_PAYMENT_ATTEMPTS', message: 'Too many attempts' } },
      ],
    });
    const config = await renderForm(form());
    await expect(config.on_initiating()).resolves.toBe(false);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'تجاوزت عدد محاولات الدفع المسموحة لهذا الطلب',
    );
  });

  it('after a payment it reports the gateway id so the server can verify it (and ignores a failure)', async () => {
    const server = fakeApi({
      'POST /payments/intent': { paymentId: ID, intentId: 'int-1', clientSecret: 'cs-1' },
      'POST /payments/gateway-id': [503, { error: { code: 'PAYMENT_GATEWAY_UNAVAILABLE' } }],
    });
    const config = await renderForm(form());
    await config.on_initiating();
    await expect(config.on_completed({ id: 'pay-1', status: 'paid' })).resolves.toBeUndefined();
    expect(server.calls.find((c) => c.path === '/payments/gateway-id').body).toEqual({
      publicCode: 'RZ-ABCD2345',
      paymentId: ID,
      gatewayPaymentId: 'pay-1',
    });
  });
});
