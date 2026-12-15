import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

// The page is a lazy chunk (ADR-047). Load it once here, with its own time limit, so the first test's 5 s wait is not
// spent on Vite transforming the page while the whole suite runs in parallel (seen as a spinner-only failure).
beforeAll(() => import('./StaffHome.jsx'), 30_000);
afterEach(() => vi.unstubAllGlobals());

const ME = (over) => ({
  staff: { id: 2, fullName: 'سارة', role: 'EMPLOYEE', mustChangePassword: false, ...over },
});
const presence = (over) => ({
  presence: { status: 'idle', pref: 'AVAILABLE', openTickets: 0, capacity: 3, ...over },
});
const NOW = '2026-12-06T10:00:00.000Z';
const EMPTY = { serverNow: NOW, tickets: [] };
const ticket = (over) => ({
  publicCode: 'RZ-AAAAAAAA',
  status: 'ASSIGNED',
  serviceName: 'تصوير',
  dueAt: '2026-12-06T13:00:00.000Z',
  assignedAt: '2026-12-06T09:00:00.000Z',
  startedAt: null,
  completedAt: null,
  ...over,
});

function renderAt(path = '/staff') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('employee home', () => {
  it('sends the first heartbeat on load and shows the status the SERVER computed', async () => {
    const server = fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence(),
      'GET /staff/tickets': EMPTY,
    });
    renderAt();

    expect(await screen.findByText('متاح')).toBeInTheDocument();
    expect(screen.getByText(/الطلبات المفتوحة: 0 من 3/)).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/staff/heartbeat')).toHaveLength(1);
  });

  it('the break button sends the preference and shows the new status', async () => {
    const user = userEvent.setup();
    const server = fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence(),
      'POST /staff/presence': presence({ status: 'away', pref: 'AWAY' }),
      'GET /staff/tickets': EMPTY,
    });
    renderAt();

    await user.click(await screen.findByRole('button', { name: 'بدء استراحة' }));

    expect(await screen.findByText('في استراحة')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'العودة للعمل' })).toBeInTheDocument();
    expect(server.calls.find((c) => c.path === '/staff/presence').body).toEqual({ pref: 'AWAY' });
  });

  it('sends the person to the login when the heartbeat answers 401', async () => {
    fakeApi({
      'GET /staff/me': vi
        .fn()
        .mockReturnValueOnce(ME())
        .mockReturnValue([401, { error: { code: 'UNAUTHORIZED', message: 'x' } }]),
      'POST /staff/heartbeat': [401, { error: { code: 'UNAUTHORIZED', message: 'x' } }],
      'GET /staff/tickets': EMPTY,
    });
    renderAt();

    expect(await screen.findByRole('heading', { name: 'دخول الموظفين' })).toBeInTheDocument();
  });

  it('is not for admins', async () => {
    fakeApi({ 'GET /staff/me': ME({ role: 'ADMIN' }) });
    renderAt();
    expect(await screen.findByText('هذه الصفحة للموظفين فقط.')).toBeInTheDocument();
  });

  it('lists the open tickets with a countdown from the server clock, each linking to its page', async () => {
    fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence({ status: 'busy', openTickets: 2 }),
      'GET /staff/tickets': {
        serverNow: NOW,
        tickets: [
          ticket({ publicCode: 'RZ-AAAAAAAA' }),
          ticket({
            publicCode: 'RZ-BBBBBBBB',
            status: 'IN_PROGRESS',
            dueAt: '2026-12-06T10:30:00.000Z',
          }),
        ],
      },
    });
    renderAt();

    const first = await screen.findByRole('link', { name: 'RZ-AAAAAAAA' });
    expect(first).toHaveAttribute('href', '/staff/tickets/RZ-AAAAAAAA');
    expect(screen.getByText('بانتظار البدء')).toBeInTheDocument();
    expect(screen.getByText('قيد التنفيذ')).toBeInTheDocument();
    const timers = screen.getAllByRole('timer');
    expect(timers[0]).toHaveTextContent('03:00:00');
    expect(timers[1]).toHaveTextContent('00:30:00');
  });

  it('says so when there is nothing to do', async () => {
    fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence(),
      'GET /staff/tickets': EMPTY,
    });
    renderAt();
    expect(await screen.findByText(/لا توجد طلبات مفتوحة الآن/)).toBeInTheDocument();
  });

  it('T5.3: completed tickets waiting for the customer to be notified come first, late ones marked in text', async () => {
    fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence(),
      'GET /staff/tickets': {
        serverNow: NOW,
        tickets: [
          ticket({
            publicCode: 'RZ-LLLLLLLL',
            status: 'COMPLETED',
            completedAt: '2026-12-05T09:30:00.000Z',
            notifiedAt: null,
            notifyLate: true,
          }),
          ticket({
            publicCode: 'RZ-CCCCCCCC',
            status: 'COMPLETED',
            completedAt: '2026-12-06T09:50:00.000Z',
            notifiedAt: null,
            notifyLate: false,
          }),
          ticket({
            publicCode: 'RZ-NNNNNNNN',
            status: 'COMPLETED',
            completedAt: '2026-12-06T08:00:00.000Z',
            notifiedAt: '2026-12-06T08:10:00.000Z',
            notifyLate: false,
          }),
        ],
      },
    });
    renderAt();

    const waiting = (
      await screen.findByRole('heading', { name: 'بانتظار إبلاغ العميل (2)' })
    ).closest('section');
    const items = within(waiting).getAllByRole('listitem');
    expect(items.map((li) => within(li).getByRole('link').textContent)).toEqual([
      'RZ-LLLLLLLL',
      'RZ-CCCCCCCC',
    ]);
    expect(items[0]).toHaveTextContent('متأخر');
    expect(items[1]).not.toHaveTextContent('متأخر');

    const notified = screen
      .getByRole('heading', { name: 'أُبلغ العميل خلال آخر 24 ساعة' })
      .closest('section');
    expect(within(notified).getByRole('link', { name: 'RZ-NNNNNNNN' })).toHaveAttribute(
      'href',
      '/staff/tickets/RZ-NNNNNNNN',
    );
    expect(screen.queryByRole('timer')).toBeNull(); // no countdown for a finished ticket
  });

  it('shows an error for the list but keeps the status card working', async () => {
    fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence(),
      'GET /staff/tickets': [500, { error: { code: 'INTERNAL', message: 'حدث خطأ في الخادم' } }],
    });
    renderAt();

    expect(await screen.findByText(/حدث خطأ في الخادم/)).toBeInTheDocument();
    expect(screen.getByText('متاح')).toBeInTheDocument();
  });
});
