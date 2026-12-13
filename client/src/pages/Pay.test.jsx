import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.jsx';
import { fakeApi } from '../test/fakeApi.js';

vi.mock('moyasar-payment-form', () => ({ default: { init: vi.fn() } }));
vi.mock('moyasar-payment-form/dist/moyasar.css', () => ({}));
afterEach(() => vi.unstubAllGlobals());

const start = (form = {}) => ({
  form: {
    publishableKey: 'pk_test_abc',
    amountHalalas: 500,
    currency: 'SAR',
    callbackUrl: 'http://localhost:5173/pay/RZ-ABCD2345/return',
    methods: ['creditcard'],
    supportedNetworks: ['mada', 'visa', 'mastercard'],
    applePay: null,
    ...form,
  },
  ticket: {
    publicCode: 'RZ-ABCD2345',
    serviceName: 'تصوير',
    branchName: 'فرع الغروب',
    totalHalalas: 500,
    expiresAt: '2026-12-13T10:30:00.000Z',
  },
});

function renderPay(answer) {
  fakeApi({
    'GET /staff/me': [401, { error: { code: 'UNAUTHORIZED' } }],
    'POST /payments/start': answer,
  });
  render(
    <MemoryRouter initialEntries={['/pay/RZ-ABCD2345']}>
      <App />
    </MemoryRouter>,
  );
}

describe('/pay accepted methods (ADR-064)', () => {
  it('cards only: lists mada, Visa and Mastercard and no wallet hints', async () => {
    renderPay(start());
    const list = await screen.findByRole('list', { name: 'طرق الدفع المتاحة' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['مدى', 'Visa', 'Mastercard']);
    expect(screen.queryByText(/Apple Pay/)).toBeNull();
    expect(screen.queryByText(/STC Pay/)).toBeNull();
  });

  it('shows Apple Pay and STC Pay only when the server enables them', async () => {
    renderPay(
      start({
        methods: ['applepay', 'stcpay', 'creditcard'],
        applePay: { label: 'Ramz', country: 'SA' },
      }),
    );
    const list = await screen.findByRole('list', { name: 'طرق الدفع المتاحة' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Apple Pay', 'STC Pay', 'مدى', 'Visa', 'Mastercard']);
    expect(screen.getByText(/متصفح Safari على أجهزة Apple/)).toBeInTheDocument();
    expect(screen.getByText(/رمز التحقق الذي يصلك من STC Pay/)).toBeInTheDocument();
  });

  // The chat button covered the STC Pay sheet's pay button on phones (found in a mobile check, ADR-064).
  it('has no floating chat button on the checkout', async () => {
    renderPay(start({ methods: ['stcpay', 'creditcard'] }));
    await screen.findByRole('list', { name: 'طرق الدفع المتاحة' });
    expect(screen.queryByRole('button', { name: 'اسأل المساعد' })).toBeNull();
  });

  it('a payment that cannot start shows the Arabic reason, not a gateway message', async () => {
    renderPay([
      503,
      { error: { code: 'PAYMENTS_UNAVAILABLE', message: 'Moyasar is not configured' } },
    ]);
    expect(await screen.findByRole('alert')).toHaveTextContent('الدفع الإلكتروني غير متاح حالياً');
    expect(screen.queryByText(/Moyasar/)).toBeNull();
  });
});
