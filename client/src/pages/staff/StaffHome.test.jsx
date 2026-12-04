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

function renderAt(path = '/staff') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('employee home', () => {
  it('sends the first heartbeat on load and shows the status the SERVER computed', async () => {
    const server = fakeApi({ 'GET /staff/me': ME(), 'POST /staff/heartbeat': presence() });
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
    });
    renderAt();

    expect(await screen.findByRole('heading', { name: 'دخول الموظفين' })).toBeInTheDocument();
  });

  it('is not for admins', async () => {
    fakeApi({ 'GET /staff/me': ME({ role: 'ADMIN' }) });
    renderAt();
    expect(await screen.findByText('هذه الصفحة للموظفين فقط.')).toBeInTheDocument();
  });
});
