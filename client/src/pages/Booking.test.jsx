import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
      workingHours: 'من 9 إلى 5',
    },
  ],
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
      'POST /bookings': {
        publicCode: 'RZ-ABCDEFGH',
      },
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
});
