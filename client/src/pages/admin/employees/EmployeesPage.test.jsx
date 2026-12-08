import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../App.jsx';
import { fakeApi } from '../../../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

// ADR-047: employee management pages on the existing admin API (ADR-022). The server is the real check
// (employees tests); these prove the pages send only the allowed fields, ask before risky actions and show the
// one-time password once.

const ME = { staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false } };
const BRANCHES = {
  branches: [
    { id: 1, nameAr: 'فرع الغروب', active: true },
    { id: 2, nameAr: 'فرع طويق', active: true },
    { id: 3, nameAr: 'فرع مغلق', active: false },
  ],
};
const SARA = {
  id: 7,
  fullName: 'سارة',
  email: 'sara@ramz.test',
  role: 'EMPLOYEE',
  active: true,
  branchId: 1,
  branch: { id: 1, nameAr: 'فرع الغروب' },
  maxOpenTickets: 3,
  mustChangePassword: false,
  openTickets: 1,
  createdAt: '2026-11-01T08:00:00.000Z',
};
const ADMIN_ROW = {
  ...SARA,
  id: 1,
  fullName: 'مدير',
  email: 'admin@ramz.test',
  role: 'ADMIN',
  branchId: null,
  branch: null,
  maxOpenTickets: 3,
  openTickets: 0,
};

function routes(over = {}) {
  return {
    'GET /staff/me': ME,
    'GET /me': { account: { id: 1, fullName: 'مدير', role: 'ADMIN', branch: null } },
    'GET /admin/branches': BRANCHES,
    'GET /admin/employees': { employees: [ADMIN_ROW, SARA] },
    'GET /admin/employees/7': { employee: SARA },
    ...over,
  };
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('admin employees list', () => {
  it('lists employees; admins are shown but not manageable here', async () => {
    fakeApi(routes());
    renderAt('/admin/employees');
    expect(await screen.findByRole('heading', { name: 'الموظفون', level: 1 })).toBeInTheDocument();
    const sara = await screen.findByRole('row', { name: /سارة/ });
    expect(sara).toHaveTextContent('1 / 3');
    expect(within(sara).getByRole('link', { name: /إدارة/ })).toHaveAttribute(
      'href',
      '/admin/employees/7',
    );
    const admin = screen.getByRole('row', { name: /admin@ramz\.test/ });
    expect(within(admin).queryByRole('link')).toBeNull();
    expect(admin).toHaveTextContent('من سطر الأوامر');
  });

  it('adding sends only the four allowed fields and shows the temporary password once', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes({
        'POST /admin/employees': [
          201,
          { employee: { ...SARA, id: 9, fullName: 'خالد' }, temporaryPassword: 'tmp-Abc123xyz9' },
        ],
      }),
    );
    renderAt('/admin/employees');
    await user.click(await screen.findByRole('button', { name: 'إضافة موظف' }));
    const form = screen.getByRole('form', { name: 'إضافة موظف' });
    // An inactive branch is not offered for a new employee.
    await waitFor(() =>
      expect(within(form).getByRole('option', { name: 'فرع طويق' })).toBeInTheDocument(),
    );
    expect(within(form).queryByRole('option', { name: /فرع مغلق/ })).toBeNull();

    await user.type(within(form).getByLabelText('الاسم الكامل'), 'خالد');
    await user.type(within(form).getByLabelText('البريد الإلكتروني'), 'Khalid@Ramz.test');
    await user.selectOptions(within(form).getByLabelText('الفرع'), '2');
    await user.clear(within(form).getByLabelText('الحد الأقصى للطلبات المفتوحة'));
    await user.type(within(form).getByLabelText('الحد الأقصى للطلبات المفتوحة'), '5');
    await user.click(within(form).getByRole('button', { name: 'إضافة' }));

    expect(await screen.findByText('tmp-Abc123xyz9')).toBeInTheDocument();
    expect(server.calls.find((c) => c.method === 'POST').body).toEqual({
      fullName: 'خالد',
      email: 'Khalid@Ramz.test',
      branchId: 2,
      maxOpenTickets: 5,
    });
    await user.click(screen.getByRole('button', { name: 'تم، أخفِها' }));
    expect(screen.queryByText('tmp-Abc123xyz9')).toBeNull();
  });

  it('shows the server refusal for a taken email', async () => {
    const user = userEvent.setup();
    fakeApi(
      routes({
        'POST /admin/employees': [
          409,
          { error: { code: 'EMAIL_TAKEN', message: 'Email already used' } },
        ],
      }),
    );
    renderAt('/admin/employees');
    await user.click(await screen.findByRole('button', { name: 'إضافة موظف' }));
    const form = screen.getByRole('form', { name: 'إضافة موظف' });
    await waitFor(() =>
      expect(within(form).getByRole('option', { name: 'فرع الغروب' })).toBeInTheDocument(),
    );
    await user.type(within(form).getByLabelText('الاسم الكامل'), 'خالد');
    await user.type(within(form).getByLabelText('البريد الإلكتروني'), 'sara@ramz.test');
    await user.selectOptions(within(form).getByLabelText('الفرع'), '1');
    await user.click(within(form).getByRole('button', { name: 'إضافة' }));
    expect(await within(form).findByText('هذا البريد مستخدم لحساب آخر.')).toBeInTheDocument();
  });
});

describe('admin employee detail', () => {
  it('saving sends only the fields that changed', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes({ 'PATCH /admin/employees/7': { employee: { ...SARA, maxOpenTickets: 4 } } }),
    );
    renderAt('/admin/employees/7');
    const form = await screen.findByRole('form', { name: 'تعديل الموظف' });
    const capacity = within(form).getByLabelText('الحد الأقصى للطلبات المفتوحة');
    await user.clear(capacity);
    await user.type(capacity, '4');
    await user.click(within(form).getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByText('حُفظت التغييرات.')).toBeInTheDocument();
    expect(server.calls.find((c) => c.method === 'PATCH').body).toEqual({ maxOpenTickets: 4 });
  });

  it('deactivation asks first, and shows why the server refused', async () => {
    const user = userEvent.setup();
    const server = fakeApi(
      routes({
        'POST /admin/employees/7/deactivate': [
          409,
          { error: { code: 'EMPLOYEE_HAS_OPEN_TICKETS', message: 'x' } },
        ],
      }),
    );
    renderAt('/admin/employees/7');
    await user.click(await screen.findByRole('button', { name: 'إيقاف الحساب' }));
    expect(server.calls.some((c) => c.path.endsWith('/deactivate'))).toBe(false); // nothing sent yet
    await user.click(screen.getByRole('button', { name: 'نعم، أوقف الحساب' }));
    expect(await screen.findByText(/لدى الموظف طلبات مفتوحة/)).toBeInTheDocument();
    expect(server.calls.some((c) => c.path === '/admin/employees/7/deactivate')).toBe(true);
  });

  it('a password reset asks first and shows the new temporary password', async () => {
    const user = userEvent.setup();
    fakeApi(
      routes({ 'POST /admin/employees/7/reset-password': { temporaryPassword: 'new-Tmp987654' } }),
    );
    renderAt('/admin/employees/7');
    await user.click(await screen.findByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
    await user.click(screen.getByRole('button', { name: 'نعم، أعد التعيين' }));
    expect(await screen.findByText('new-Tmp987654')).toBeInTheDocument();
  });

  it('an admin account is not editable here', async () => {
    fakeApi(routes({ 'GET /admin/employees/1': { employee: ADMIN_ROW } }));
    renderAt('/admin/employees/1');
    expect(await screen.findByText(/تُدار من سطر الأوامر فقط/)).toBeInTheDocument();
    expect(screen.queryByRole('form')).toBeNull();
  });
});
