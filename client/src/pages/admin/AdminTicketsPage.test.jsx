import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const NOW = '2026-12-06T10:00:00.000Z';
const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const TICKETS = {
  serverNow: NOW,
  tickets: [
    {
      ticketId: 11,
      publicCode: 'RZ-AAAAAAAA',
      status: 'ASSIGNED',
      serviceName: 'تصوير',
      branchId: 1,
      branchName: 'فرع الغروب',
      employeeId: 7,
      employeeName: 'سارة',
      dueAt: '2026-12-06T13:00:00.000Z',
      assignedAt: '2026-12-06T09:00:00.000Z',
    },
    {
      ticketId: 12,
      publicCode: 'RZ-BBBBBBBB',
      status: 'IN_PROGRESS',
      serviceName: 'طباعة',
      branchId: 1,
      branchName: 'فرع الغروب',
      employeeId: 7,
      employeeName: 'سارة',
      dueAt: '2026-12-06T10:30:00.000Z',
      assignedAt: '2026-12-06T09:00:00.000Z',
    },
    {
      ticketId: 13,
      publicCode: 'RZ-DDDDDDDD',
      status: 'ASSIGNED',
      serviceName: 'تصوير',
      branchId: 2,
      branchName: 'فرع طويق',
      employeeId: 20,
      employeeName: 'فهد',
      dueAt: '2026-12-06T13:00:00.000Z',
      assignedAt: '2026-12-06T09:00:00.000Z',
    },
  ],
};
const emp = (id, fullName, status, openTickets, capacity = 3) => ({
  id,
  fullName,
  status,
  openTickets,
  capacity,
  lastSeenAgoSeconds: 5,
});
const BOARD = {
  branches: [
    {
      id: 1,
      nameAr: 'فرع الغروب',
      waiting: 0,
      waitingLong: 0,
      counts: {},
      employees: [
        emp(7, 'سارة', 'busy', 2),
        emp(8, 'خالد', 'idle', 0),
        emp(9, 'منى', 'at_capacity', 3),
      ],
    },
    {
      id: 2,
      nameAr: 'فرع طويق',
      waiting: 0,
      waitingLong: 0,
      counts: {},
      employees: [emp(20, 'فهد', 'busy', 1), emp(21, 'ليلى', 'idle', 0)],
    },
  ],
};
const ERROR = (status, code) => [status, { error: { code, message: 'x', requestId: 'r' } }];

function renderPage(routes) {
  const server = fakeApi({
    'GET /staff/me': ME,
    'GET /admin/tickets': TICKETS,
    'GET /admin/availability': BOARD,
    ...routes,
  });
  render(
    <MemoryRouter initialEntries={['/admin/tickets']}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

const reassignPosts = (server) =>
  server.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/reassign'));

async function openForm(user, code) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`نقل الطلب ${code}`) }));
  return screen.findByRole('form', { name: new RegExp(`نقل الطلب ${code}`) });
}

describe('admin open tickets and reassignment', () => {
  it('lists the open tickets with owner, status and a countdown from the server clock', async () => {
    renderPage();

    const table = await screen.findByRole('table', { name: 'الطلبات المفتوحة' });
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]).getByText(/RZ-AAAAAAAA/)).toBeInTheDocument();
    expect(within(rows[1]).getByText('سارة')).toBeInTheDocument();
    expect(within(rows[1]).getByText('بانتظار البدء')).toBeInTheDocument();
    expect(within(rows[1]).getByRole('timer')).toHaveTextContent('03:00:00');
    expect(within(rows[2]).getByText('قيد التنفيذ')).toBeInTheDocument();
    expect(within(rows[2]).getByRole('timer')).toHaveTextContent('00:30:00');
  });

  it('flags a ticket whose customer email bounced (T5.6), in words', async () => {
    renderPage({
      'GET /admin/tickets': {
        ...TICKETS,
        tickets: TICKETS.tickets.map((t, i) => ({
          ...t,
          emailProblem: i === 0 ? 'BOUNCED' : null,
        })),
      },
    });
    const table = await screen.findByRole('table', { name: 'الطلبات المفتوحة' });
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('البريد مرتجع');
    expect(rows[2]).not.toHaveTextContent('البريد مرتجع');
  });

  it('offers only the other employees of the SAME branch', async () => {
    const user = userEvent.setup();
    renderPage();

    const form = await openForm(user, 'RZ-AAAAAAAA');
    const options = within(within(form).getByRole('combobox', { name: 'الموظف الجديد' }))
      .getAllByRole('option')
      .map((option) => option.textContent);

    expect(options).toHaveLength(3); // the prompt, خالد, منى
    expect(options.join('|')).toContain('خالد');
    expect(options.join('|')).toContain('منى');
    expect(options.join('|')).not.toContain('سارة'); // the current owner
    expect(options.join('|')).not.toContain('فهد'); // another branch
  });

  it('for a ticket of the second branch it offers the people of that branch only', async () => {
    const user = userEvent.setup();
    renderPage();

    const form = await openForm(user, 'RZ-DDDDDDDD');
    const options = within(form)
      .getAllByRole('option')
      .map((option) => option.textContent)
      .join('|');

    expect(options).toContain('ليلى');
    expect(options).not.toContain('فهد'); // the owner
    for (const other of ['خالد', 'منى', 'سارة']) expect(options).not.toContain(other);
  });

  it('sends the choices and the owner the screen showed, then says it is done and reloads', async () => {
    const user = userEvent.setup();
    const list = vi
      .fn()
      .mockReturnValueOnce(TICKETS)
      .mockReturnValue({ serverNow: NOW, tickets: [] });
    const server = renderPage({
      'GET /admin/tickets': list,
      'POST /admin/tickets/11/reassign': {
        ticketId: 11,
        status: 'ASSIGNED',
        employeeId: 8,
        wasInProgress: false,
        targetOverCapacity: false,
      },
    });

    const form = await openForm(user, 'RZ-AAAAAAAA');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'الموظف الجديد' }), '8');
    await user.selectOptions(
      within(form).getByRole('combobox', { name: 'السبب' }),
      'WORKLOAD_BALANCE',
    );
    await user.click(within(form).getByRole('button', { name: 'تأكيد النقل' }));

    expect(await screen.findByText(/نُقل الطلب RZ-AAAAAAAA إلى الموظف الجديد/)).toBeInTheDocument();
    expect(reassignPosts(server)).toHaveLength(1);
    expect(reassignPosts(server)[0].body).toEqual({
      employeeId: 8,
      fromEmployeeId: 7,
      reasonCode: 'WORKLOAD_BALANCE',
    });
    expect(await screen.findByText('لا توجد طلبات مفتوحة.')).toBeInTheDocument(); // reloaded
  });

  it('cannot be sent without choosing an employee', async () => {
    const user = userEvent.setup();
    const server = renderPage();

    const form = await openForm(user, 'RZ-AAAAAAAA');

    expect(within(form).getByRole('button', { name: 'تأكيد النقل' })).toBeDisabled();
    expect(reassignPosts(server)).toHaveLength(0);
  });

  it('the reason "other" needs a note, and the note is sent trimmed', async () => {
    const user = userEvent.setup();
    const server = renderPage({
      'POST /admin/tickets/11/reassign': { ticketId: 11, employeeId: 8, targetOverCapacity: false },
    });

    const form = await openForm(user, 'RZ-AAAAAAAA');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'الموظف الجديد' }), '8');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'السبب' }), 'OTHER');
    expect(within(form).getByRole('button', { name: 'تأكيد النقل' })).toBeDisabled();

    await user.type(within(form).getByLabelText(/ملاحظة/), '  إجازة طارئة  ');
    await user.click(within(form).getByRole('button', { name: 'تأكيد النقل' }));

    await screen.findByText(/نُقل الطلب/);
    expect(reassignPosts(server)[0].body).toMatchObject({
      reasonCode: 'OTHER',
      note: 'إجازة طارئة',
    });
  });

  it('warns before moving to an employee at capacity, and after the server says so', async () => {
    const user = userEvent.setup();
    renderPage({
      'POST /admin/tickets/11/reassign': { ticketId: 11, employeeId: 9, targetOverCapacity: true },
    });

    const form = await openForm(user, 'RZ-AAAAAAAA');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'الموظف الجديد' }), '9');
    expect(within(form).getByText(/وصل إلى حد السعة \(3\/3\)/)).toBeInTheDocument();

    await user.click(within(form).getByRole('button', { name: 'تأكيد النقل' }));
    expect(await screen.findByText(/تنبيه: الموظف تجاوز حد السعة/)).toBeInTheDocument();
  });

  it('tells the admin that an in-progress ticket goes back to waiting to be started', async () => {
    const user = userEvent.setup();
    renderPage();

    const form = await openForm(user, 'RZ-BBBBBBBB');

    expect(within(form).getByText(/سيعود إلى «بانتظار البدء»/)).toBeInTheDocument();
  });

  it('shows the server refusal (the ticket changed meanwhile) and still reloads the list', async () => {
    const user = userEvent.setup();
    const server = renderPage({
      'POST /admin/tickets/11/reassign': ERROR(409, 'TICKET_STATE_CHANGED'),
    });

    const form = await openForm(user, 'RZ-AAAAAAAA');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'الموظف الجديد' }), '8');
    await user.click(within(form).getByRole('button', { name: 'تأكيد النقل' }));

    expect(await screen.findByText(/تغيّرت حالة هذا الطلب/)).toBeInTheDocument();
    expect(
      server.calls.filter((c) => c.path === '/admin/tickets' && c.method === 'GET').length,
    ).toBe(2);
  });

  it('shows an error when the list cannot be loaded', async () => {
    renderPage({
      'GET /admin/tickets': [500, { error: { code: 'INTERNAL', message: 'حدث خطأ في الخادم' } }],
    });
    expect(await screen.findByText(/حدث خطأ في الخادم/)).toBeInTheDocument();
  });

  it('is not for employees', async () => {
    renderPage({ 'GET /staff/me': { staff: { ...ME.staff, role: 'EMPLOYEE' } } });
    expect(await screen.findByText('هذه الصفحة للمدير فقط.')).toBeInTheDocument();
  });
});
