import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App.jsx';
import { fakeApi } from '../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

// T7.5 (ADR-046): the personal account page. The server is the real check (account.int.test.js); these tests prove
// the page sends only what it may, shows the server's answers and uses the right frame for each role.

const UNAUTHORIZED = [401, { error: { code: 'UNAUTHORIZED', message: 'x' } }];
const staffMe = (role) => ({
  staff: { id: 5, fullName: role === 'ADMIN' ? 'مدير' : 'سارة', role, mustChangePassword: false },
});
const account = (role, over = {}) => ({
  account: {
    id: 5,
    fullName: role === 'ADMIN' ? 'مدير' : 'سارة',
    email: 'me@ramz.test',
    role,
    active: true,
    branch: role === 'ADMIN' ? null : { id: 1, nameAr: 'فرع الغروب' },
    maxOpenTickets: role === 'ADMIN' ? null : 3,
    createdAt: '2026-11-01T08:00:00.000Z',
    ...over,
  },
});

function routes(role, over = {}) {
  return {
    'GET /staff/me': staffMe(role),
    'GET /me': account(role),
    'POST /staff/heartbeat': {
      presence: { status: 'idle', pref: 'AVAILABLE', openTickets: 0, capacity: 3 },
    },
    ...over,
  };
}

function renderMe() {
  return render(
    <MemoryRouter initialEntries={['/me']}>
      <App />
    </MemoryRouter>,
  );
}

describe('/me personal account', () => {
  it('a visitor is sent to the login page', async () => {
    fakeApi({ 'GET /staff/me': UNAUTHORIZED });
    renderMe();
    expect(await screen.findByRole('heading', { name: 'دخول الموظفين' })).toBeInTheDocument();
  });

  it('an admin sees it inside the admin sidebar, without branch or capacity', async () => {
    fakeApi(routes('ADMIN'));
    renderMe();
    const nav = await screen.findByRole('navigation', { name: 'قائمة الإدارة' });
    expect(within(nav).getByRole('link', { name: 'حسابي' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const info = (await screen.findByRole('heading', { name: 'معلومات الحساب' })).closest(
      'section',
    );
    expect(info).toHaveTextContent('مدير النظام');
    expect(within(info).queryByText('الفرع', { selector: 'dt' })).toBeNull();
    expect(within(info).queryByText('الحد الأقصى للطلبات المفتوحة')).toBeNull();
  });

  it('an employee sees read-only role, branch and status', async () => {
    fakeApi(routes('EMPLOYEE'));
    renderMe();
    const info = (await screen.findByRole('heading', { name: 'معلومات الحساب' })).closest(
      'section',
    );
    expect(info).toHaveTextContent('موظف');
    expect(info).toHaveTextContent('فرع الغروب');
    expect(info).toHaveTextContent('نشط');
    expect(within(info).queryByRole('textbox')).toBeNull();
  });

  it('saving the name sends only the name and updates the sidebar', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes('EMPLOYEE', {
        'PATCH /me': account('EMPLOYEE', { fullName: 'سارة أحمد' }),
      }),
    );
    renderMe();

    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    const name = screen.getByLabelText('الاسم الكامل');
    await user.clear(name);
    await user.type(name, 'سارة أحمد');
    const profile = screen.getByRole('heading', { name: 'المعلومات الشخصية' }).closest('section');
    expect(within(profile).queryByLabelText('كلمة المرور الحالية')).toBeNull(); // only for an email change
    await user.click(screen.getByRole('button', { name: 'حفظ' }));

    expect(await screen.findByText('حُفظت التغييرات.')).toBeInTheDocument();
    expect(server.calls.find((c) => c.method === 'PATCH').body).toEqual({ fullName: 'سارة أحمد' });
    const nav = screen.getByRole('navigation', { name: 'قائمة الموظف' }).closest('aside');
    expect(nav).toHaveTextContent('سارة أحمد');
  });

  it("changing the email asks for the current password and shows the server's refusal", async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes('EMPLOYEE', {
        'PATCH /me': [
          400,
          {
            error: {
              code: 'VALIDATION_ERROR',
              message: 'x',
              details: [{ path: 'currentPassword', code: 'custom', message: 'incorrect' }],
            },
          },
        ],
      }),
    );
    renderMe();

    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    const profile = screen.getByRole('heading', { name: 'المعلومات الشخصية' }).closest('section');
    const email = within(profile).getByLabelText('البريد الإلكتروني');
    await user.clear(email);
    await user.type(email, 'new@ramz.test');
    await user.type(within(profile).getByLabelText('كلمة المرور الحالية'), 'wrong password');
    await user.click(within(profile).getByRole('button', { name: 'حفظ' }));

    expect(await within(profile).findByText('كلمة المرور الحالية غير صحيحة.')).toBeInTheDocument();
    const body = server.calls.find((c) => c.method === 'PATCH').body;
    expect(body).toEqual({ email: 'new@ramz.test', currentPassword: 'wrong password' });
    expect(Object.keys(body)).not.toContain('role');
  });

  it('the password form checks the confirmation locally and sends only the two passwords', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes('EMPLOYEE', { 'POST /staff/change-password': { csrfToken: 'new-token' } }),
    );
    renderMe();

    const form = (await screen.findByRole('heading', { name: 'تغيير كلمة المرور' })).closest(
      'section',
    );
    await user.type(within(form).getByLabelText('كلمة المرور الحالية'), 'old passphrase 123');
    await user.type(within(form).getByLabelText('كلمة المرور الجديدة'), 'a new passphrase 42');
    await user.type(within(form).getByLabelText('تأكيد كلمة المرور الجديدة'), 'something else');
    await user.click(within(form).getByRole('button', { name: 'تغيير كلمة المرور' }));
    expect(await within(form).findByText('كلمتا المرور غير متطابقتين.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.path === '/staff/change-password')).toBe(false);

    const confirm = within(form).getByLabelText('تأكيد كلمة المرور الجديدة');
    await user.clear(confirm);
    await user.type(confirm, 'a new passphrase 42');
    // Show/hide works on all three fields.
    await user.click(within(form).getByLabelText('إظهار كلمات المرور'));
    expect(confirm).toHaveAttribute('type', 'text');
    await user.click(within(form).getByRole('button', { name: 'تغيير كلمة المرور' }));

    expect(await within(form).findByText(/تم تغيير كلمة المرور/)).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.find((c) => c.path === '/staff/change-password').body).toEqual({
        currentPassword: 'old passphrase 123',
        newPassword: 'a new passphrase 42',
      }),
    );
    expect(within(form).getByLabelText('كلمة المرور الحالية')).toHaveValue('');
  });
});

// ADR-047: a new email is confirmed by a link sent to it. The server is the real check (account.int.test.js).
describe('/me email confirmation', () => {
  const TOKEN = 'abcDEF123_-'.padEnd(43, 'x');
  const pending = {
    pendingEmail: 'new@ramz.test',
    pendingEmailExpiresAt: '2026-12-09T08:00:00.000Z',
  };

  function renderAt(path) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    );
  }

  it('after a request, shows the address waiting for its link and the old email stays', async () => {
    const user = userEvent.setup();
    fakeApi(routes('EMPLOYEE', { 'PATCH /me': account('EMPLOYEE', pending) }));
    renderMe();
    await user.click(await screen.findByRole('button', { name: 'تعديل' }));
    const profile = screen.getByRole('heading', { name: 'المعلومات الشخصية' }).closest('section');
    const email = within(profile).getByLabelText('البريد الإلكتروني');
    await user.clear(email);
    await user.type(email, 'new@ramz.test');
    await user.type(within(profile).getByLabelText('كلمة المرور الحالية'), 'correct password');
    await user.click(within(profile).getByRole('button', { name: 'حفظ' }));

    expect(await within(profile).findByText(/بانتظار تأكيد البريد الجديد/)).toBeInTheDocument();
    expect(within(profile).getByText('new@ramz.test')).toBeInTheDocument();
    expect(within(profile).getByText('me@ramz.test')).toBeInTheDocument(); // still the login
  });

  it('a pending change can be cancelled', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes('EMPLOYEE', {
        'GET /me': account('EMPLOYEE', pending),
        'DELETE /me/email/pending': account('EMPLOYEE', {
          pendingEmail: null,
          pendingEmailExpiresAt: null,
        }),
      }),
    );
    renderMe();
    await user.click(await screen.findByRole('button', { name: 'إلغاء تغيير البريد' }));
    await waitFor(() => expect(screen.queryByText(/بانتظار تأكيد البريد الجديد/)).toBeNull());
    expect(server.calls.some((c) => c.method === 'DELETE' && c.path === '/me/email/pending')).toBe(
      true,
    );
  });

  it('the link page posts the token from the fragment once and shows the new email', async () => {
    const server = fakeApi(
      routes('EMPLOYEE', {
        'POST /me/email/confirm': account('EMPLOYEE', { email: 'new@ramz.test' }),
      }),
    );
    renderAt(`/me/confirm-email#token=${TOKEN}`);
    expect(await screen.findByText(/تم تأكيد بريدك الجديد/)).toBeInTheDocument();
    const posts = server.calls.filter((c) => c.path === '/me/email/confirm');
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ token: TOKEN });
  });

  it('shows the server refusal for an old or used link, and sends nothing without a token', async () => {
    const server = fakeApi(
      routes('EMPLOYEE', {
        'POST /me/email/confirm': [
          400,
          { error: { code: 'EMAIL_CONFIRMATION_INVALID', message: 'x' } },
        ],
      }),
    );
    const first = renderAt(`/me/confirm-email#token=${TOKEN}`);
    expect(await screen.findByText(/رابط التأكيد غير صالح/)).toBeInTheDocument();
    first.unmount();

    renderAt('/me/confirm-email');
    expect(await screen.findByText(/رابط التأكيد غير صالح/)).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/me/email/confirm')).toHaveLength(1);
  });

  it('a link opened while logged out survives the login and is then confirmed', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes('EMPLOYEE', {
        'GET /staff/me': UNAUTHORIZED,
        'POST /staff/login': { staff: staffMe('EMPLOYEE').staff, csrfToken: 't2' },
        'POST /me/email/confirm': account('EMPLOYEE', { email: 'new@ramz.test' }),
      }),
    );
    renderAt(`/me/confirm-email#token=${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'دخول الموظفين' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'me@ramz.test');
    await user.type(screen.getByLabelText('كلمة المرور'), 'a long passphrase');
    await user.click(screen.getByRole('button', { name: 'دخول' }));
    expect(await screen.findByText(/تم تأكيد بريدك الجديد/)).toBeInTheDocument();
    expect(server.calls.find((c) => c.path === '/me/email/confirm').body).toEqual({ token: TOKEN });
  });
});
