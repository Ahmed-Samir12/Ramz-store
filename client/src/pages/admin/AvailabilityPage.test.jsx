import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const BOARD = {
  branches: [
    {
      id: 1,
      nameAr: 'فرع الغروب',
      waiting: 2,
      waitingLong: 1,
      counts: { idle: 1, busy: 0, at_capacity: 0, away: 0, offline: 1 },
      employees: [
        {
          id: 7,
          fullName: 'سارة',
          status: 'idle',
          openTickets: 0,
          capacity: 3,
          lastSeenAgoSeconds: 5,
        },
        {
          id: 8,
          fullName: 'خالد',
          status: 'offline',
          openTickets: 1,
          capacity: 3,
          lastSeenAgoSeconds: 700,
        },
      ],
    },
    {
      id: 2,
      nameAr: 'فرع طويق',
      waiting: 0,
      waitingLong: 0,
      counts: { idle: 0, busy: 0, at_capacity: 0, away: 0, offline: 0 },
      employees: [],
    },
  ],
};

function renderBoard() {
  return render(
    <MemoryRouter initialEntries={['/admin/availability']}>
      <App />
    </MemoryRouter>,
  );
}

describe('availability board', () => {
  it('shows each branch with its employees, statuses and last seen', async () => {
    fakeApi({ 'GET /staff/me': ME, 'GET /admin/availability': BOARD });
    renderBoard();

    const table = await screen.findByRole('table', { name: 'موظفو فرع الغروب' });
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]).getByText('سارة')).toBeInTheDocument();
    expect(within(rows[1]).getByText('متاح')).toBeInTheDocument();
    expect(within(rows[1]).getByText('الآن')).toBeInTheDocument();
    expect(within(rows[1]).getByText('0 / 3 طلبات')).toBeInTheDocument();
    expect(within(rows[2]).getByText('غير متصل')).toBeInTheDocument();
    expect(within(rows[2]).getByText('منذ 11 د')).toBeInTheDocument();
    expect(within(rows[2]).getByText('1 / 3 طلبات')).toBeInTheDocument();
    expect(screen.getByText('لا يوجد موظفون في هذا الفرع حالياً.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'موظفو فرع طويق' })).toBeNull();
  });

  it('sums the server counts across branches and shows each branch counters, unavailable apart from offline', async () => {
    const board = structuredClone(BOARD);
    board.branches[1].counts = { idle: 0, busy: 2, at_capacity: 1, away: 1, offline: 0 };
    fakeApi({ 'GET /staff/me': ME, 'GET /admin/availability': board });
    renderBoard();

    const summary = await screen.findByRole('region', { name: 'ملخص الحضور في كل الفروع' });
    const card = (label) =>
      within(summary).getByRole('heading', { name: label }).closest('article');
    expect(card('إجمالي الموظفين')).toHaveTextContent('6');
    expect(card('متاح')).toHaveTextContent('1');
    expect(card('مشغول')).toHaveTextContent('2');
    expect(card('مكتمل السعة')).toHaveTextContent('1');
    expect(card('غير متاح')).toHaveTextContent('1');
    expect(card('غير متصل')).toHaveTextContent('1');

    const tuwaiq = screen.getByRole('list', { name: 'ملخص فرع طويق' });
    const stat = (label) =>
      within(tuwaiq)
        .getAllByRole('listitem')
        .find((li) => li.textContent.endsWith(label));
    expect(stat('الموظفون')).toHaveTextContent('4');
    expect(stat('مشغول')).toHaveTextContent('2');
    expect(stat('بانتظار الإسناد')).toHaveTextContent('0');
    const ghurub = screen.getByRole('list', { name: 'ملخص فرع الغروب' });
    expect(
      within(ghurub)
        .getAllByRole('listitem')
        .find((li) => li.textContent.endsWith('بانتظار الإسناد')),
    ).toHaveTextContent('2');
  });

  it('loads the board once (no extra polling) and shows when it was last updated', async () => {
    const server = fakeApi({ 'GET /staff/me': ME, 'GET /admin/availability': BOARD });
    renderBoard();
    await screen.findByRole('table', { name: 'موظفو فرع الغروب' });
    expect(await screen.findByText(/آخر تحديث:/)).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/admin/availability')).toHaveLength(1);
  });

  it('warns when paid tickets wait more than 15 minutes, only for the branch that has them', async () => {
    fakeApi({ 'GET /staff/me': ME, 'GET /admin/availability': BOARD });
    renderBoard();

    const alert = await screen.findByText(/بانتظار موظف منذ أكثر من 15 دقيقة/);
    expect(alert).toHaveTextContent('1 طلب');
    expect(screen.getAllByText(/بانتظار موظف منذ أكثر من 15 دقيقة/)).toHaveLength(1);
  });

  it('shows an error when the board cannot be loaded', async () => {
    fakeApi({
      'GET /staff/me': ME,
      'GET /admin/availability': [
        500,
        { error: { code: 'INTERNAL', message: 'حدث خطأ في الخادم' } },
      ],
    });
    renderBoard();
    expect(await screen.findByText(/حدث خطأ في الخادم/)).toBeInTheDocument();
  });
});
