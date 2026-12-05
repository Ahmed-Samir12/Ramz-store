import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.jsx';
import { fakeApi } from '../test/fakeApi.js';

afterEach(() => vi.unstubAllGlobals());

const UNAUTHORIZED = [401, { error: { code: 'UNAUTHENTICATED', message: 'سجّل الدخول أولاً' } }];
const staff = (extra) => ({
  staff: { id: 1, fullName: 'مدير', role: 'ADMIN', mustChangePassword: false, ...extra },
});

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('RequireAdmin', () => {
  it('sends a visitor to the login page', async () => {
    fakeApi({ 'GET /staff/me': UNAUTHORIZED });
    renderAt('/admin/services');
    expect(await screen.findByRole('heading', { name: 'دخول الموظفين' })).toBeInTheDocument();
  });

  it('sends a temporary-password account to change the password', async () => {
    fakeApi({ 'GET /staff/me': staff({ mustChangePassword: true }) });
    renderAt('/admin/services');
    expect(await screen.findByRole('heading', { name: 'تغيير كلمة المرور' })).toBeInTheDocument();
  });

  it('tells a non-admin that the page is for admins', async () => {
    fakeApi({ 'GET /staff/me': staff({ role: 'EMPLOYEE' }) });
    renderAt('/admin/services');
    expect(await screen.findByText('هذه الصفحة للمدير فقط.')).toBeInTheDocument();
  });

  it('shows the admin area to an admin', async () => {
    fakeApi({
      'GET /staff/me': staff(),
      'GET /admin/services': { services: [] },
    });
    renderAt('/admin');
    expect(await screen.findByRole('navigation', { name: 'قائمة الإدارة' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'نظرة عامة' })).toBeInTheDocument();
  });

  it('shows an error with retry when the session check fails (not "logged out")', async () => {
    fakeApi({ 'GET /staff/me': [500, { error: { code: 'INTERNAL', message: 'x' } }] });
    renderAt('/admin');
    expect(await screen.findByText('تعذّر التحقق من الجلسة.')).toBeInTheDocument();
  });
});
