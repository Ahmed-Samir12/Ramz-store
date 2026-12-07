import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const CODE = 'RZ-AAAAAAAA';
const NOW = '2026-12-06T10:00:00.000Z';
const ME = { staff: { id: 2, fullName: 'سارة', role: 'EMPLOYEE', mustChangePassword: false } };
const HEARTBEAT = { presence: { status: 'busy', pref: 'AVAILABLE', openTickets: 1, capacity: 3 } };
const ERROR = (status, code) => [status, { error: { code, message: 'x', requestId: 'r' } }];

const view = (over = {}) => ({
  serverNow: NOW,
  ticket: {
    publicCode: CODE,
    status: 'ASSIGNED',
    serviceName: 'تصوير',
    branchName: 'فرع الغروب',
    customerName: 'أحمد',
    customerPhone: null,
    whatsappUrl: null,
    answers: [
      { name: 'doc', label: 'اسم الوثيقة', type: 'text', value: '<script>alert(1)</script>' },
      { name: 'urgent', label: 'عاجل', type: 'checkbox', value: true },
      { name: 'note', label: 'ملاحظة', type: 'text', value: null },
    ],
    paidAt: '2026-12-05T13:00:00.000Z',
    dueAt: '2026-12-06T13:00:00.000Z',
    assignedAt: '2026-12-05T13:05:00.000Z',
    startedAt: null,
    completedAt: null,
    ...over,
  },
});

const completed = (over = {}) =>
  view({
    status: 'COMPLETED',
    customerPhone: '966501234567',
    whatsappUrl: 'https://wa.me/966501234567?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7',
    completedAt: '2026-12-06T09:00:00.000Z',
    ...over,
  });

function renderTicket(routes) {
  const server = fakeApi({
    'GET /staff/me': ME,
    'POST /staff/heartbeat': HEARTBEAT,
    'GET /staff/tickets': { serverNow: NOW, tickets: [] },
    ...routes,
  });
  render(
    <MemoryRouter initialEntries={[`/staff/tickets/${CODE}`]}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

const posts = (server) => server.calls.filter((c) => c.method === 'POST' && c.path.includes(CODE));

describe('employee ticket page', () => {
  it('shows the answers as text (markup is not interpreted), the countdown and the customer name', async () => {
    renderTicket({ [`GET /staff/tickets/${CODE}`]: view() });

    expect(await screen.findByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(document.querySelector('script:not([src])')).toBeNull();
    expect(screen.getByText('اسم الوثيقة')).toBeInTheDocument();
    expect(screen.getByText('نعم')).toBeInTheDocument(); // the checkbox
    expect(screen.getByText('—')).toBeInTheDocument(); // the unanswered field
    expect(screen.getByText(/أحمد/)).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('03:00:00');
  });

  it('an assigned ticket can be started, and only started: no Complete and no WhatsApp yet', async () => {
    const user = userEvent.setup();
    const answers = vi
      .fn()
      .mockReturnValueOnce(view())
      .mockReturnValue(view({ status: 'IN_PROGRESS' }));
    const server = renderTicket({
      [`GET /staff/tickets/${CODE}`]: answers,
      [`POST /staff/tickets/${CODE}/start`]: { publicCode: CODE, status: 'IN_PROGRESS' },
    });

    expect(screen.queryByRole('button', { name: 'إنهاء الطلب' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'بدء العمل' }));

    expect(await screen.findByRole('button', { name: 'إنهاء الطلب' })).toBeInTheDocument();
    expect(posts(server).map((c) => c.path)).toEqual([`/staff/tickets/${CODE}/start`]);
    expect(screen.queryByText('إبلاغ العميل عبر واتساب')).toBeNull();
  });

  it('completing asks for a confirmation first, and only the confirmation posts', async () => {
    const user = userEvent.setup();
    const answers = vi
      .fn()
      .mockReturnValueOnce(view({ status: 'IN_PROGRESS', startedAt: NOW }))
      .mockReturnValue(completed());
    const server = renderTicket({
      [`GET /staff/tickets/${CODE}`]: answers,
      [`POST /staff/tickets/${CODE}/complete`]: { publicCode: CODE, status: 'COMPLETED' },
    });

    await user.click(await screen.findByRole('button', { name: 'إنهاء الطلب' }));
    expect(posts(server)).toHaveLength(0); // the first click only asks

    await user.click(screen.getByRole('button', { name: 'رجوع' })); // changed my mind
    expect(posts(server)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'إنهاء الطلب' }));
    await user.click(screen.getByRole('button', { name: 'تأكيد الإنهاء' }));

    expect(
      await screen.findByRole('link', { name: 'إبلاغ العميل عبر واتساب' }),
    ).toBeInTheDocument();
    expect(posts(server).map((c) => c.path)).toEqual([`/staff/tickets/${CODE}/complete`]);
  });

  it('a completed ticket shows the WhatsApp button that opens the prepared message safely', async () => {
    renderTicket({ [`GET /staff/tickets/${CODE}`]: completed() });

    const link = await screen.findByRole('link', { name: 'إبلاغ العميل عبر واتساب' });
    expect(link).toHaveAttribute('href', completed().ticket.whatsappUrl);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('966501234567')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'بدء العمل' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'إنهاء الطلب' })).toBeNull();
  });

  it('opening WhatsApp marks nothing; marking needs its own confirmation (ADR-012)', async () => {
    const user = userEvent.setup();
    let notified = false;
    const server = renderTicket({
      [`GET /staff/tickets/${CODE}`]: () =>
        notified
          ? completed({
              notifiedAt: '2026-12-06T09:30:00.000Z',
              notifiedBy: { id: 2, name: 'سارة' },
            })
          : completed({ notifiedAt: null, notifiedBy: null }),
      [`POST /staff/tickets/${CODE}/notified`]: () => {
        notified = true;
        return { publicCode: CODE, notifiedAt: '2026-12-06T09:30:00.000Z', alreadyNotified: false };
      },
    });

    await user.click(await screen.findByRole('button', { name: 'تم إبلاغ العميل' }));
    expect(posts(server)).toEqual([]); // the first click only asks
    await user.click(screen.getByRole('button', { name: 'رجوع' }));
    expect(posts(server)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'تم إبلاغ العميل' }));
    await user.click(screen.getByRole('button', { name: 'نعم، تم الإرسال' }));

    expect(await screen.findByText(/تم إبلاغ العميل في .* بواسطة سارة/)).toBeInTheDocument();
    expect(posts(server).map((c) => c.path)).toEqual([`/staff/tickets/${CODE}/notified`]);
    expect(screen.queryByRole('button', { name: 'تم إبلاغ العميل' })).toBeNull();
  });

  it('an already notified ticket shows who and when, and no mark button', async () => {
    renderTicket({
      [`GET /staff/tickets/${CODE}`]: completed({
        notifiedAt: '2026-12-06T09:30:00.000Z',
        notifiedBy: { id: 9, name: 'مدير' },
      }),
    });
    expect(await screen.findByText(/بواسطة مدير/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تم إبلاغ العميل' })).toBeNull();
  });

  it('never follows a link that is not WhatsApp', async () => {
    renderTicket({
      [`GET /staff/tickets/${CODE}`]: completed({ whatsappUrl: 'javascript:alert(1)' }),
    });

    expect(await screen.findByText(/غير صالح لإنشاء رابط واتساب/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'إبلاغ العميل عبر واتساب' })).toBeNull();
  });

  it('shows the server refusal after the deadline and then the ticket as it really is', async () => {
    const user = userEvent.setup();
    const answers = vi
      .fn()
      .mockReturnValueOnce(view())
      .mockReturnValue(view({ status: 'TIMED_OUT' }));
    renderTicket({
      [`GET /staff/tickets/${CODE}`]: answers,
      [`POST /staff/tickets/${CODE}/start`]: ERROR(409, 'TICKET_DEADLINE_PASSED'),
    });

    await user.click(await screen.findByRole('button', { name: 'بدء العمل' }));

    expect(await screen.findByText(/انتهت مهلة هذا الطلب/)).toBeInTheDocument();
    expect(await screen.findByText('انتهت المهلة')).toBeInTheDocument(); // the reloaded status
    expect(screen.queryByRole('button', { name: 'بدء العمل' })).toBeNull();
  });

  it('says so for a ticket that is not mine or does not exist (the server answers 404 for both)', async () => {
    renderTicket({ [`GET /staff/tickets/${CODE}`]: ERROR(404, 'NOT_FOUND') });
    expect(await screen.findByText('لم نجد هذا الطلب ضمن طلباتك.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'العودة إلى لوحتي' })).toHaveAttribute(
      'href',
      '/staff',
    );
  });
});
