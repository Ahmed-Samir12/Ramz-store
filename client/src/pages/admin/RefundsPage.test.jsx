import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const QUEUE = {
  failedRefunds: [
    {
      refundId: 5,
      ticketId: 11,
      ticketCode: 'RZ-AAAAAAAA',
      ticketStatus: 'REFUND_FAILED',
      serviceName: 'تصوير',
      branchName: 'فرع الغروب',
      amountHalalas: 1250,
      attempts: 6,
      lastErrorCode: 'GATEWAY_PARTLY_REFUNDED',
      createdAt: '2026-12-06T10:00:00.000Z',
      timedOutAt: '2026-12-06T09:00:00.000Z',
    },
  ],
  timedOutWithoutRefund: [
    {
      ticketId: 21,
      ticketCode: 'RZ-BBBBBBBB',
      serviceName: 'طباعة',
      branchName: 'فرع طويق',
      priceHalalas: 500,
      timedOutAt: '2026-12-06T09:00:00.000Z',
      canQueue: true,
    },
    {
      ticketId: 22,
      ticketCode: 'RZ-CCCCCCCC',
      serviceName: 'طباعة',
      branchName: 'فرع طويق',
      priceHalalas: 500,
      timedOutAt: '2026-12-06T09:00:00.000Z',
      canQueue: false,
    },
  ],
};
const EMPTY = { failedRefunds: [], timedOutWithoutRefund: [] };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/refunds']}>
      <App />
    </MemoryRouter>,
  );
}

describe('admin refund queue', () => {
  it('lists failed refunds with the reason in Arabic, and the timed-out tickets with no refund', async () => {
    fakeApi({ 'GET /staff/me': ME, 'GET /admin/refunds': QUEUE });
    renderPage();

    const failed = await screen.findByRole('table', { name: 'استردادات تعثّرت' });
    const row = within(failed).getAllByRole('row')[1];
    expect(within(row).getByText(/RZ-AAAAAAAA/)).toBeInTheDocument();
    expect(within(row).getByText(/أُعيد جزء من المبلغ من لوحة البوابة/)).toBeInTheDocument();
    expect(within(row).getByText(/راجع الدفعة في لوحة موسيار/)).toBeInTheDocument();
    expect(within(row).getByText('تعذر الاسترداد التلقائي')).toBeInTheDocument();
    expect(within(row).getByText(/12\.50/)).toBeInTheDocument();

    const timedOut = screen.getByRole('table', { name: 'طلبات انتهت مهلتها بلا استرداد' });
    expect(within(timedOut).getByRole('button', { name: /RZ-BBBBBBBB/ })).toBeInTheDocument();
    // No PAID payment: the system offers no action, only the instruction.
    expect(within(timedOut).queryByRole('button', { name: /RZ-CCCCCCCC/ })).toBeNull();
    expect(within(timedOut).getByText(/راجع لوحة موسيار يدوياً/)).toBeInTheDocument();
  });

  it('retry posts to the refund, says so, and reloads the list', async () => {
    const user = userEvent.setup();
    const list = vi.fn().mockReturnValueOnce(QUEUE).mockReturnValue(EMPTY);
    const server = fakeApi({
      'GET /staff/me': ME,
      'GET /admin/refunds': list,
      'POST /admin/refunds/5/retry': { refundId: 5, ticketId: 11 },
    });
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: /إعادة محاولة الاسترداد للطلب RZ-AAAAAAAA/ }),
    );

    expect(
      await screen.findByText(/أُعيد الاسترداد للطلب RZ-AAAAAAAA إلى الطابور/),
    ).toBeInTheDocument();
    expect(await screen.findByText('لا توجد استردادات متعثرة.')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
      '/admin/refunds/5/retry',
    ]);
  });

  it('queue-refund posts to the ticket', async () => {
    const user = userEvent.setup();
    const server = fakeApi({
      'GET /staff/me': ME,
      'GET /admin/refunds': QUEUE,
      'POST /admin/tickets/21/queue-refund': { ticketId: 21 },
    });
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: /إنشاء طلب استرداد للطلب RZ-BBBBBBBB/ }),
    );

    expect(
      await screen.findByText(/أُضيف الطلب RZ-BBBBBBBB إلى طابور الاسترداد/),
    ).toBeInTheDocument();
    expect(server.calls.at(-2)).toMatchObject({
      method: 'POST',
      path: '/admin/tickets/21/queue-refund',
    });
  });

  it('shows the server answer when the action is refused (409) and still reloads', async () => {
    const user = userEvent.setup();
    const server = fakeApi({
      'GET /staff/me': ME,
      'GET /admin/refunds': QUEUE,
      'POST /admin/refunds/5/retry': [
        409,
        { error: { code: 'REFUND_NOT_FAILED', message: 'x', requestId: 'r' } },
      ],
    });
    renderPage();

    await user.click(await screen.findByRole('button', { name: /إعادة محاولة الاسترداد/ }));

    expect(
      await screen.findByText('هذا الاسترداد لم يعد متعثراً. حدّث الصفحة.'),
    ).toBeInTheDocument();
    expect(
      server.calls.filter((c) => c.path === '/admin/refunds' && c.method === 'GET'),
    ).toHaveLength(2);
  });

  it('says so when the queue is empty', async () => {
    fakeApi({ 'GET /staff/me': ME, 'GET /admin/refunds': EMPTY });
    renderPage();
    expect(await screen.findByText('لا توجد استردادات متعثرة.')).toBeInTheDocument();
    expect(screen.getByText('لا توجد طلبات من هذا النوع.')).toBeInTheDocument();
  });

  it('shows an error when the queue cannot be loaded', async () => {
    fakeApi({
      'GET /staff/me': ME,
      'GET /admin/refunds': [500, { error: { code: 'INTERNAL', message: 'حدث خطأ في الخادم' } }],
    });
    renderPage();
    expect(await screen.findByText(/حدث خطأ في الخادم/)).toBeInTheDocument();
  });

  it('is not for employees', async () => {
    fakeApi({
      'GET /staff/me': { staff: { ...ME.staff, role: 'EMPLOYEE' } },
      'GET /admin/refunds': QUEUE,
    });
    renderPage();
    expect(await screen.findByText('هذه الصفحة للمدير فقط.')).toBeInTheDocument();
  });

  describe('close a refund by hand (ADR-059)', () => {
    it('asks for a note, explains the effect, posts it and reloads', async () => {
      const user = userEvent.setup();
      const list = vi.fn().mockReturnValueOnce(QUEUE).mockReturnValue(EMPTY);
      const server = fakeApi({
        'GET /staff/me': ME,
        'GET /admin/refunds': list,
        'POST /admin/refunds/5/close': { refundId: 5, ticketId: 11 },
      });
      renderPage();

      await user.click(
        await screen.findByRole('button', { name: 'إغلاق الاسترداد يدوياً للطلب RZ-AAAAAAAA' }),
      );
      const form = screen.getByRole('form', { name: /إغلاق الاسترداد يدوياً للطلب RZ-AAAAAAAA/ });
      expect(within(form).getByRole('heading')).toHaveFocus();
      expect(within(form).getByText(/لن يتواصل النظام مع موسيار/)).toBeInTheDocument();
      expect(within(form).getByText(/12\.50/)).toBeInTheDocument();

      // too short: refused on the page, nothing sent
      await user.type(within(form).getByLabelText('سبب الإغلاق وكيف أُعيد المبلغ'), 'قصير');
      await user.click(within(form).getByRole('button', { name: 'تأكيد الإغلاق' }));
      expect(await within(form).findByText(/10 أحرف على الأقل/)).toBeInTheDocument();
      expect(server.calls.filter((c) => c.method === 'POST')).toEqual([]);

      await user.type(
        within(form).getByLabelText('سبب الإغلاق وكيف أُعيد المبلغ'),
        ' - أعيد بتحويل بنكي',
      );
      await user.click(within(form).getByRole('button', { name: 'تأكيد الإغلاق' }));

      expect(
        await screen.findByText(/أُغلق الاسترداد للطلب RZ-AAAAAAAA يدوياً/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('form')).toBeNull();
      expect(server.calls.filter((c) => c.method === 'POST')).toEqual([
        expect.objectContaining({
          path: '/admin/refunds/5/close',
          body: { note: 'قصير - أعيد بتحويل بنكي' },
        }),
      ]);
      expect(await screen.findByText('لا توجد استردادات متعثرة.')).toBeInTheDocument();
    });

    it('cancel closes the form without sending anything', async () => {
      const user = userEvent.setup();
      const server = fakeApi({ 'GET /staff/me': ME, 'GET /admin/refunds': QUEUE });
      renderPage();

      await user.click(await screen.findByRole('button', { name: /إغلاق الاسترداد يدوياً/ }));
      await user.click(screen.getByRole('button', { name: 'إلغاء' }));

      expect(screen.queryByRole('form')).toBeNull();
      expect(server.calls.filter((c) => c.method === 'POST')).toEqual([]);
    });
  });
});
