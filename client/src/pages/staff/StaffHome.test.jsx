import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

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

  it('shows the tickets completed in the last day, with a way to notify the customer', async () => {
    fakeApi({
      'GET /staff/me': ME(),
      'POST /staff/heartbeat': presence(),
      'GET /staff/tickets': {
        serverNow: NOW,
        tickets: [
          ticket({
            publicCode: 'RZ-CCCCCCCC',
            status: 'COMPLETED',
            completedAt: '2026-12-06T09:30:00.000Z',
          }),
        ],
      },
    });
    renderAt();

    expect(await screen.findByText('اكتملت خلال آخر 24 ساعة')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'RZ-CCCCCCCC' })).toHaveAttribute(
      'href',
      '/staff/tickets/RZ-CCCCCCCC',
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
