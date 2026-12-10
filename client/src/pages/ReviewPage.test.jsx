import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi } from '../test/fakeApi.js';
import { ReviewPage } from './ReviewPage.jsx';

afterEach(() => vi.unstubAllGlobals());

const renderPage = () =>
  render(
    <MemoryRouter>
      <ReviewPage />
    </MemoryRouter>,
  );

async function fill(user) {
  await user.type(screen.getByLabelText('رقم الطلب'), 'rz-abcd2345');
  await user.type(screen.getByLabelText('رقم الجوال'), '٠٥٠١٢٣٤٥٦٧');
  await user.type(screen.getByLabelText('رأيك'), 'خدمة ممتازة وسريعة.');
  await user.type(screen.getByLabelText('الاسم الذي يظهر مع رأيك'), 'نورة ع.');
}

describe('ReviewPage (ADR-058)', () => {
  it('sends the review in a POST body with the rating and consent, then says it waits for review', async () => {
    const user = userEvent.setup();
    const server = fakeApi({ 'POST /reviews': [201, { review: { status: 'PENDING' } }] });
    renderPage();

    await fill(user);
    await user.click(screen.getByLabelText(/4 من 5/));
    await user.click(screen.getByLabelText(/أوافق على نشر رأيي/));
    await user.click(screen.getByRole('button', { name: 'إرسال الرأي' }));

    expect(await screen.findByRole('heading', { name: 'شكراً لمشاركتك رأيك' })).toBeInTheDocument();
    expect(screen.getByText(/بعد مراجعته/)).toBeInTheDocument();
    const post = server.calls.find((c) => c.method === 'POST' && c.path === '/reviews');
    expect(post.body).toEqual({
      publicCode: 'RZ-ABCD2345',
      phone: '0501234567',
      displayName: 'نورة ع.',
      rating: 4,
      text: 'خدمة ممتازة وسريعة.',
      consent: true,
      website: '',
    });
  });

  it('asks for a rating before sending anything', async () => {
    const user = userEvent.setup();
    const server = fakeApi({});
    renderPage();

    await fill(user);
    await user.click(screen.getByRole('button', { name: 'إرسال الرأي' }));

    expect(screen.getByRole('alert')).toHaveTextContent('اختر تقييماً');
    expect(server.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('shows the server answer for a ticket that is not completed yet', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /reviews': [409, { error: { code: 'REVIEW_NOT_ALLOWED', message: 'x' } }],
    });
    renderPage();

    await fill(user);
    await user.click(screen.getByLabelText(/5 من 5/));
    await user.click(screen.getByLabelText(/أوافق على نشر رأيي/));
    await user.click(screen.getByRole('button', { name: 'إرسال الرأي' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('بعد اكتماله فقط');
  });
});
