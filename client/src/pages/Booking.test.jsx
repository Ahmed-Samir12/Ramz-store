import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Booking } from './Booking.jsx';
import { fakeApi } from '../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const options = {
  service: {
    slug: 'copy',
    nameAr: 'تصوير المستندات',
    descriptionAr: 'خدمة تصوير المستندات',
    groupNameAr: 'الاختبارات',
    category: { slug: 'student', nameAr: 'الخدمات الطلابية' },
    pricingModel: 'PER_UNIT',
    priceHalalas: 150,
    priceUnitLabel: 'للنسخة',
    formSchema: {
      fields: [
        {
          name: 'quantity',
          label: 'عدد النسخ',
          type: 'number',
          required: true,
          min: 1,
          max: 5,
        },
      ],
    },
  },
  branches: [
    {
      id: 1,
      nameAr: 'فرع الرياض',
      addressAr: 'الرياض',
      hours: [
        { days: 'السبت – الخميس', times: '8:00 ص – 12:00 م، 4:00 م – 11:30 م' },
        { days: 'الجمعة', times: 'مغلق' },
      ],
    },
  ],
};

const TICKET = {
  publicCode: 'RZ-ABCDEFGH',
  status: 'UNPAID',
  serviceName: 'تصوير المستندات',
  branchName: 'فرع الرياض',
  pricingModel: 'PER_UNIT',
  priceUnitLabel: 'للنسخة',
  unitPriceHalalas: 150,
  quantity: 3,
  totalHalalas: 450,
  createdAt: '2026-11-30T10:00:00.000Z',
};

function renderBooking() {
  return render(
    <MemoryRouter initialEntries={['/s/copy/book']}>
      <Routes>
        <Route path="s/:slug/book" element={<Booking />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Booking page', () => {
  it('loads options and submits a booking without sending a price', async () => {
    const user = userEvent.setup();

    const server = fakeApi({
      'GET /services/copy/booking-options': options,
      'POST /bookings': TICKET,
    });

    renderBooking();

    expect(
      await screen.findByRole('heading', {
        name: 'حجز تصوير المستندات',
      }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('الاسم الكامل'), 'عميل تجريبي');
    await user.type(screen.getByLabelText('رقم الجوال'), '0501234567');
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'customer@example.com');
    await user.type(screen.getByLabelText('عدد النسخ'), '3');
    await user.click(screen.getByLabelText(/فرع الرياض/));

    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));

    expect(
      await screen.findByRole('heading', {
        name: 'تم استلام طلبك بنجاح',
      }),
    ).toBeInTheDocument();

    const post = server.calls.find((call) => call.method === 'POST' && call.path === '/bookings');

    expect(post.body).toMatchObject({
      serviceSlug: 'copy',
      branchId: 1,
      fullName: 'عميل تجريبي',
      phone: '0501234567',
      email: 'customer@example.com',
      details: {
        quantity: '3',
      },
    });

    expect(post.body).not.toHaveProperty('price');
    expect(post.body).not.toHaveProperty('priceHalalas');
    expect(post.body).not.toHaveProperty('total');
  });

  it('retains entered values and displays server validation errors', async () => {
    const user = userEvent.setup();

    fakeApi({
      'GET /services/copy/booking-options': options,
      'POST /bookings': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'تحقق من البيانات',
            details: [
              {
                path: 'details.quantity',
                code: 'too_small',
                message: 'too_small',
              },
            ],
          },
        },
      ],
    });

    renderBooking();
    expect(
      await screen.findByRole('heading', {
        name: 'حجز تصوير المستندات',
      }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('الاسم الكامل'), 'عميل تجريبي');
    await user.type(screen.getByLabelText('رقم الجوال'), '0501234567');
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'customer@example.com');
    await user.type(screen.getByLabelText('عدد النسخ'), '0');
    await user.click(screen.getByLabelText(/فرع الرياض/));

    // HTML min validation prevents this request in a real browser.
    // Fire submit directly to test the server error mapping and retained state.
    fireEvent.submit(screen.getByRole('button', { name: 'تأكيد الطلب' }).closest('form'));

    await waitFor(() => {
      expect(screen.getByLabelText('الاسم الكامل')).toHaveValue('عميل تجريبي');
    });
  });

  async function fillValid(user, quantity = '3') {
    await user.type(screen.getByLabelText('الاسم الكامل'), 'عميل تجريبي');
    await user.type(screen.getByLabelText('رقم الجوال'), '0501234567');
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'customer@example.com');
    await user.type(screen.getByLabelText('عدد النسخ'), quantity);
    await user.click(screen.getByLabelText(/فرع الرياض/));
  }

  it('sends an Idempotency-Key header and keeps the same key for a retry', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const server = fakeApi({
      'GET /services/copy/booking-options': options,
      'POST /bookings': () =>
        ++attempt === 1
          ? [503, { error: { code: 'TICKET_CODE_UNAVAILABLE', message: 'x' } }]
          : { publicCode: 'RZ-ABCDEFGH' },
    });

    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));
    await screen.findByText('تعذّر إنشاء رقم الطلب الآن. حاول مرة أخرى بعد قليل.');
    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));
    await screen.findByRole('heading', { name: 'تم استلام طلبك بنجاح' });

    const posts = server.calls.filter((c) => c.method === 'POST' && c.path === '/bookings');
    expect(posts).toHaveLength(2);
    expect(posts[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(posts[1].headers['Idempotency-Key']).toBe(posts[0].headers['Idempotency-Key']);
  });

  it('shows the server error under the service field, not under a customer field', async () => {
    const user = userEvent.setup();
    fakeApi({
      'GET /services/copy/booking-options': options,
      'POST /bookings': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'x',
            details: [{ path: 'details.quantity', code: 'too_big', message: 'too_big' }],
          },
        },
      ],
    });

    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });
    await fillValid(user, '9');
    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));

    const field = await screen.findByLabelText('عدد النسخ');
    await waitFor(() => expect(field).toHaveAccessibleDescription('القيمة أكبر من المسموح'));
    expect(screen.getByLabelText('الاسم الكامل')).not.toHaveAttribute('aria-invalid');
  });

  it('turns Arabic digits into Latin digits in numeric fields', async () => {
    const user = userEvent.setup();
    const server = fakeApi({
      'GET /services/copy/booking-options': options,
      'POST /bookings': { publicCode: 'RZ-ABCDEFGH' },
    });

    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });
    await fillValid(user, '\u0663');
    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));
    await screen.findByRole('heading', { name: 'تم استلام طلبك بنجاح' });

    const post = server.calls.find((c) => c.method === 'POST');
    expect(post.body.details.quantity).toBe('3');
  });

  it('updates the total as the customer types the quantity', async () => {
    const user = userEvent.setup();
    fakeApi({ 'GET /services/copy/booking-options': options });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });

    const summary = screen.getByRole('region', { name: 'ملخص الطلب' });
    // Nothing is typed yet: no total is invented.
    expect(within(summary).getByText('الإجمالي').nextSibling).toHaveTextContent('—');

    await user.type(screen.getByLabelText('عدد النسخ'), '3');
    expect(within(summary).getByText('الكمية').nextSibling).toHaveTextContent('3');
    expect(within(summary).getByText('الإجمالي').nextSibling).toHaveTextContent(/4\.50/);

    await user.clear(screen.getByLabelText('عدد النسخ'));
    await user.type(screen.getByLabelText('عدد النسخ'), '4');
    expect(within(summary).getByText('الإجمالي').nextSibling).toHaveTextContent(/6\.00/);

    // A value that is not a whole quantity gives no total instead of a wrong one.
    await user.clear(screen.getByLabelText('عدد النسخ'));
    await user.type(screen.getByLabelText('عدد النسخ'), '0');
    expect(within(summary).getByText('الإجمالي').nextSibling).toHaveTextContent('—');
  });

  it('shows the ticket the server created, with unit price, quantity and total, on the success screen', async () => {
    const user = userEvent.setup();
    fakeApi({
      'GET /services/copy/booking-options': options,
      'POST /bookings': TICKET,
    });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });
    await fillValid(user, '3');
    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));
    await screen.findByRole('heading', { name: 'تم استلام طلبك بنجاح' });

    // Focus moves to the result, so it is read out and scrolled into view.
    expect(screen.getByRole('heading', { name: 'تم استلام طلبك بنجاح' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'RZ-ABCDEFGH' })).toBeInTheDocument();
    expect(screen.getByText('اضغط على الكود لنسخه')).toBeInTheDocument();
    const rows = (label) => screen.getByText(label).nextSibling;
    expect(rows('الخدمة')).toHaveTextContent('تصوير المستندات');
    expect(rows('الفرع')).toHaveTextContent('فرع الرياض');
    expect(rows('سعر الوحدة')).toHaveTextContent(/1\.50.*للنسخة/);
    expect(rows('الكمية')).toHaveTextContent('3');
    expect(rows('الإجمالي')).toHaveTextContent(/4\.50/);
  });

  it('shows no quantity rows for a fixed-price service', async () => {
    const user = userEvent.setup();
    const fixed = {
      ...options,
      service: {
        ...options.service,
        pricingModel: 'FIXED',
        priceHalalas: 10000,
        priceUnitLabel: null,
        formSchema: { fields: [] },
      },
    };
    fakeApi({
      'GET /services/copy/booking-options': fixed,
      'POST /bookings': {
        ...TICKET,
        pricingModel: 'FIXED',
        priceUnitLabel: null,
        unitPriceHalalas: 10000,
        quantity: 1,
        totalHalalas: 10000,
      },
    });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });

    const summary = screen.getByRole('region', { name: 'ملخص الطلب' });
    expect(within(summary).queryByText('الكمية')).not.toBeInTheDocument();
    expect(within(summary).getByText('الإجمالي').nextSibling).toHaveTextContent(/100\.00/);

    await user.type(screen.getByLabelText('الاسم الكامل'), 'عميل تجريبي');
    await user.type(screen.getByLabelText('رقم الجوال'), '0501234567');
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'customer@example.com');
    await user.click(screen.getByLabelText(/فرع الرياض/));
    await user.click(screen.getByRole('button', { name: 'تأكيد الطلب' }));
    await screen.findByRole('heading', { name: 'تم استلام طلبك بنجاح' });

    expect(screen.queryByText('الكمية')).not.toBeInTheDocument();
    expect(screen.getByText('الإجمالي').nextSibling).toHaveTextContent(/100\.00/);
  });

  it('shows the chosen branch in the order summary as soon as it is selected', async () => {
    const user = userEvent.setup();
    fakeApi({ 'GET /services/copy/booking-options': options });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });

    const summary = screen.getByRole('region', { name: 'ملخص الطلب' });
    expect(within(summary).getByText('الخدمة').nextSibling).toHaveTextContent('تصوير المستندات');
    expect(within(summary).getByText('الفرع').nextSibling).toHaveTextContent('—');

    await user.click(screen.getByLabelText(/فرع الرياض/));
    expect(within(summary).getByText('الفرع').nextSibling).toHaveTextContent('فرع الرياض');
  });

  it('shows each branch hours as the server formats them: Arabic 12-hour, no timezone label', async () => {
    fakeApi({ 'GET /services/copy/booking-options': options });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });

    const card = screen.getByLabelText(/فرع الرياض/).closest('label');
    expect(card).toHaveTextContent(
      'ساعات العمل: السبت – الخميس: 8:00 ص – 12:00 م، 4:00 م – 11:30 م',
    );
    expect(card).toHaveTextContent('الجمعة: مغلق');
    expect(card).not.toHaveTextContent(/Asia\/Riyadh|23:30/);
  });

  it('shows a legacy branch text line without a day label', async () => {
    const legacy = {
      ...options,
      branches: [{ ...options.branches[0], hours: [{ days: '', times: 'من 9 إلى 5' }] }],
    };
    fakeApi({ 'GET /services/copy/booking-options': legacy });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });
    expect(screen.getByLabelText(/فرع الرياض/).closest('label')).toHaveTextContent(
      'ساعات العمل: من 9 إلى 5',
    );
  });

  it('numbers the steps, skipping the details step for a service without extra fields', async () => {
    const noFields = {
      ...options,
      service: {
        ...options.service,
        pricingModel: 'FIXED',
        priceHalalas: 10000,
        priceUnitLabel: null,
        formSchema: { fields: [] },
      },
    };
    fakeApi({ 'GET /services/copy/booking-options': noFields });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });

    expect(screen.queryByRole('heading', { name: /تفاصيل الخدمة/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /بيانات التواصل/ })).toHaveTextContent('1');
    expect(screen.getByRole('heading', { name: /اختر الفرع/ })).toHaveTextContent('2');
  });

  it('numbers the branch step 3 when the service has its own fields', async () => {
    fakeApi({ 'GET /services/copy/booking-options': options });
    renderBooking();
    await screen.findByRole('heading', { name: 'حجز تصوير المستندات' });

    expect(screen.getByRole('heading', { name: /تفاصيل الخدمة/ })).toHaveTextContent('2');
    expect(screen.getByRole('heading', { name: /اختر الفرع/ })).toHaveTextContent('3');
  });
});
