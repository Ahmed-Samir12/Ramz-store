import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const report = (over = {}) => ({
  windowDays: 30,
  lateAfterMinutes: 30,
  notifiedCount: 12,
  avgMinutes: 42.5,
  p90Minutes: 95,
  maxMinutes: 300,
  outstanding: {
    count: 1,
    late: 1,
    oldest: [
      {
        ticketId: 7,
        publicCode: 'RZ-AAAAAAAA',
        serviceName: 'تصوير',
        branchId: 1,
        branchName: 'فرع الغروب',
        employeeId: 3,
        employeeName: 'سارة',
        completedAt: '2026-12-06T08:00:00.000Z',
        waitingMinutes: 120,
        late: true,
      },
    ],
  },
  ...over,
});

function renderPage(routes) {
  const server = fakeApi({ 'GET /staff/me': ME, ...routes });
  render(
    <MemoryRouter initialEntries={['/admin/notifications']}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

describe('admin notifications page (T5.3)', () => {
  it('shows the delay numbers and the waiting tickets, late in text', async () => {
    renderPage({ 'GET /admin/reports/notifications?days=30': report() });

    expect(await screen.findByText('43 دقيقة')).toBeInTheDocument(); // average
    expect(screen.getByText('1 ساعة و35 دقيقة')).toBeInTheDocument(); // p90
    expect(screen.getByText(/بانتظار الإبلاغ \(1، منها 1 متأخرة\)/)).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /RZ-AAAAAAAA/ });
    expect(within(row).getByText('سارة')).toBeInTheDocument();
    expect(row).toHaveTextContent('متأخر');
    expect(screen.queryByText('966501234567')).toBeNull(); // no phone until asked
  });

  it('the contact is loaded only on request; marking needs a confirmation and reloads', async () => {
    const user = userEvent.setup();
    let marked = false;
    const server = renderPage({
      'GET /admin/reports/notifications?days=30': () =>
        marked
          ? report({ outstanding: { count: 0, late: 0, oldest: [] }, notifiedCount: 13 })
          : report(),
      'GET /admin/tickets/7/contact': {
        ticketId: 7,
        publicCode: 'RZ-AAAAAAAA',
        customerName: 'أحمد',
        customerPhone: '966501234567',
        whatsappUrl: 'https://wa.me/966501234567?text=x',
      },
      'POST /admin/tickets/7/notified': () => {
        marked = true;
        return { publicCode: 'RZ-AAAAAAAA', alreadyNotified: false };
      },
    });

    await user.click(
      await screen.findByRole('button', { name: 'عرض بيانات التواصل للطلب RZ-AAAAAAAA' }),
    );
    expect(await screen.findByText('966501234567')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'إبلاغ العميل عبر واتساب' })).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    );

    await user.click(screen.getByRole('button', { name: 'تسجيل إبلاغ العميل للطلب RZ-AAAAAAAA' }));
    expect(server.calls.filter((c) => c.method === 'POST')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'نعم، تم الإرسال' }));

    expect(await screen.findByText('كل العملاء أُبلغوا.')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
      '/admin/tickets/7/notified',
    ]);
  });

  it('changing the window asks the server again', async () => {
    const user = userEvent.setup();
    const server = renderPage({
      'GET /admin/reports/notifications?days=30': report(),
      'GET /admin/reports/notifications?days=7': report({ notifiedCount: 3, avgMinutes: null }),
    });
    await screen.findByText('43 دقيقة');
    await user.selectOptions(screen.getByLabelText(/الفترة/), '7');
    expect(await screen.findByText('—', { selector: 'dd' })).toBeInTheDocument();
    expect(server.calls.map((c) => c.path)).toContain('/admin/reports/notifications?days=7');
  });

  it('never follows a contact link that is not WhatsApp', async () => {
    const user = userEvent.setup();
    renderPage({
      'GET /admin/reports/notifications?days=30': report(),
      'GET /admin/tickets/7/contact': {
        customerName: 'أحمد',
        customerPhone: '966501234567',
        whatsappUrl: 'javascript:alert(1)',
      },
    });
    await user.click(
      await screen.findByRole('button', { name: 'عرض بيانات التواصل للطلب RZ-AAAAAAAA' }),
    );
    await screen.findByText('966501234567');
    expect(screen.queryByRole('link', { name: 'إبلاغ العميل عبر واتساب' })).toBeNull();
  });
});

describe('email problems on the notifications page (T5.5/T5.6)', () => {
  const problems = {
    items: [
      {
        maskedEmail: 's***@example.com',
        reason: 'BOUNCED',
        ticketId: 9,
        publicCode: 'RZ-CCCCCCCC',
        firstSeenAt: '2026-12-06T08:00:00.000Z',
        lastSeenAt: '2026-12-06T08:00:00.000Z',
      },
    ],
  };

  it('lists masked addresses and loads the full one only on request (audited on the server)', async () => {
    const user = userEvent.setup();
    const server = renderPage({
      'GET /admin/reports/notifications?days=30': report(),
      'GET /admin/email-problems?limit=50': problems,
      'GET /admin/tickets/9/email': {
        ticketId: 9,
        publicCode: 'RZ-CCCCCCCC',
        email: 'sara.k@example.com',
        reason: 'BOUNCED',
      },
    });

    const row = await screen.findByRole('row', { name: /RZ-CCCCCCCC/ });
    expect(row).toHaveTextContent('s***@example.com');
    expect(row).toHaveTextContent('البريد مرتجع');
    expect(server.calls.some((c) => c.path === '/admin/tickets/9/email')).toBe(false);

    await user.click(
      within(row).getByRole('button', { name: /إظهار البريد كاملاً للطلب RZ-CCCCCCCC/ }),
    );
    expect(await within(row).findByText('sara.k@example.com')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/admin/tickets/9/email')).toHaveLength(1);
  });

  it('says so when there is no problem', async () => {
    renderPage({
      'GET /admin/reports/notifications?days=30': report(),
      'GET /admin/email-problems?limit=50': { items: [] },
    });
    expect(await screen.findByText('لا توجد مشاكل في البريد.')).toBeInTheDocument();
  });
});
