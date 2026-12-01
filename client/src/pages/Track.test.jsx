import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { Track } from './Track.jsx';
import { fakeApi } from '../test/fakeApi.js';
import { TICKET_STATUS } from '../lib/ticketStatus.js';

afterEach(() => vi.unstubAllGlobals());

const ticket = (status = 'PAID_UNASSIGNED', extra = {}) => ({
  publicCode: 'RZ-ABCD2345',
  status,
  serviceName: 'تصوير المستندات',
  branchName: 'فرع الرياض',
  createdAt: '2026-11-29T10:00:00.000Z',
  expiresAt: null,
  paidAt: '2026-11-29T10:05:00.000Z',
  dueAt: '2026-11-30T10:05:00.000Z',
  completedAt: null,
  timedOutAt: null,
  ...extra,
});

function renderTrack() {
  return render(
    <MemoryRouter>
      <Track />
    </MemoryRouter>,
  );
}

async function fill(user, code = 'rz-abcd2345', phone = '0501234567') {
  await user.type(screen.getByLabelText('رقم الطلب'), code);
  await user.type(screen.getByLabelText('رقم الجوال'), phone);
  await user.click(screen.getByRole('button', { name: 'عرض حالة الطلب' }));
}

describe('Track page', () => {
  it('sends the code and phone in a POST body (never in the URL) and shows the answer', async () => {
    const user = userEvent.setup();
    const server = fakeApi({ 'POST /track': { ticket: ticket() } });
    renderTrack();

    await fill(user);

    const result = await screen.findByRole('heading', { name: 'تصوير المستندات' });
    expect(result).toBeInTheDocument();
    expect(screen.getByText('تم الدفع، بانتظار الإسناد')).toBeInTheDocument();
    expect(screen.getByText('فرع الرياض')).toBeInTheDocument();

    const post = server.calls.find((call) => call.method === 'POST' && call.path === '/track');
    expect(post.path).toBe('/track'); // no query string
    expect(post.body).toEqual({ publicCode: 'RZ-ABCD2345', phone: '0501234567' });
  });

  it('turns Arabic digits into Latin digits before sending', async () => {
    const user = userEvent.setup();
    const server = fakeApi({ 'POST /track': { ticket: ticket() } });
    renderTrack();

    await fill(user, 'RZ-ABCD2345', '٠٥٠١٢٣٤٥٦٧');
    await screen.findByRole('heading', { name: 'تصوير المستندات' });

    expect(server.calls.find((c) => c.path === '/track').body.phone).toBe('0501234567');
  });

  it('shows one generic message when nothing matches, and no result', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /track': [
        404,
        { error: { code: 'TICKET_NOT_FOUND', message: 'x', requestId: 'req-1' } },
      ],
    });
    renderTrack();

    await fill(user);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/لم نجد طلباً بهذه البيانات/)).toBeInTheDocument();
    expect(screen.queryByText('تصوير المستندات')).not.toBeInTheDocument();
  });

  it('shows a field error for a badly formed code', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /track': [
        400,
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'x',
            details: [
              {
                location: 'body',
                path: 'publicCode',
                code: 'custom',
                message: 'invalid_ticket_code',
              },
            ],
          },
        },
      ],
    });
    renderTrack();

    await fill(user, 'RZ-BAD');

    expect(await screen.findByText(/رقم الطلب غير صحيح/)).toBeInTheDocument();
  });

  it('tells the customer to wait when the server says too many attempts', async () => {
    const user = userEvent.setup();
    fakeApi({ 'POST /track': [429, { error: { code: 'TOO_MANY_REQUESTS', message: 'x' } }] });
    renderTrack();

    await fill(user);

    expect(await screen.findByText(/محاولات كثيرة/)).toBeInTheDocument();
  });

  it.each(Object.entries(TICKET_STATUS))(
    'shows the Arabic label for status %s',
    async (status, info) => {
      const user = userEvent.setup();
      fakeApi({ 'POST /track': { ticket: ticket(status) } });
      renderTrack();

      await fill(user);

      expect(await screen.findByText(info.label)).toBeInTheDocument();
    },
  );

  it('shows the refund sentence for a timed-out ticket', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /track': { ticket: ticket('TIMED_OUT', { timedOutAt: '2026-11-30T10:06:00.000Z' }) },
    });
    renderTrack();

    await fill(user);

    expect(await screen.findByText(/عدة أيام/)).toBeInTheDocument();
  });

  it('shows only the ticket fields: no name, phone or email, even if the server sent more', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /track': {
        ticket: ticket('PAID_UNASSIGNED', {
          customerName: 'اسم سري',
          customerPhone: '966501234567',
          customerEmail: 'secret@example.com',
        }),
      },
    });
    const { container } = renderTrack();

    await fill(user);
    await screen.findByRole('heading', { name: 'تصوير المستندات' });

    expect(container.textContent).not.toContain('اسم سري');
    expect(container.textContent).not.toContain('966501234567');
    expect(container.textContent).not.toContain('secret@example.com');
  });

  it('shows the progress timeline with the current step marked', async () => {
    const user = userEvent.setup();
    fakeApi({ 'POST /track': { ticket: ticket('ASSIGNED') } });
    renderTrack();
    await fill(user);

    const list = within(await screen.findByRole('region', { name: 'مراحل الطلب' })).getByRole(
      'list',
    );
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.timeline__label').firstChild.textContent)).toEqual([
      'استلام الطلب',
      'الدفع',
      'إسناد الطلب',
      'تنفيذ الطلب',
      'اكتمال الطلب',
    ]);
    const current = items.filter((li) => li.getAttribute('aria-current') === 'step');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent('تنفيذ الطلب');
    expect(items[0]).toHaveTextContent('مكتملة');
    expect(items[4]).toHaveTextContent('قادمة');
  });

  it('shows the timeout and refund path instead of the work steps', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /track': {
        ticket: ticket('REFUND_PENDING', { timedOutAt: '2026-11-30T10:06:00.000Z' }),
      },
    });
    renderTrack();
    await fill(user);

    const region = await screen.findByRole('region', { name: 'مراحل الطلب' });
    expect(within(region).getByText(/انتهاء المهلة/)).toBeInTheDocument();
    expect(
      within(region)
        .getByText(/استرداد المبلغ/)
        .closest('li'),
    ).toHaveAttribute('aria-current', 'step');
    expect(within(region).queryByText(/تنفيذ الطلب/)).not.toBeInTheDocument();
  });

  it('lists the payment deadline for an unpaid ticket', async () => {
    const user = userEvent.setup();
    fakeApi({
      'POST /track': {
        ticket: ticket('UNPAID', {
          paidAt: null,
          dueAt: null,
          expiresAt: '2026-11-29T10:30:00.000Z',
        }),
      },
    });
    renderTrack();
    await fill(user);

    expect(await screen.findByText('يُلغى تلقائياً إن لم يُدفع قبل')).toBeInTheDocument();
  });
});
