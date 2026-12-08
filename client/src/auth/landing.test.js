import { describe, expect, it } from 'vitest';
import { landing } from './landing.js';

const admin = { role: 'ADMIN', mustChangePassword: false };
const employee = { role: 'EMPLOYEE', mustChangePassword: false };

describe('landing after login', () => {
  it('goes to the role home without a from', () => {
    expect(landing(admin)).toBe('/admin');
    expect(landing(employee)).toBe('/staff');
  });

  it('sends an admin back to the admin page they came from', () => {
    expect(landing(admin, '/admin/refunds')).toBe('/admin/refunds');
  });

  it('never sends an employee to an admin page (shared computer after an admin logout)', () => {
    expect(landing(employee, '/admin')).toBe('/staff');
    expect(landing(employee, '/admin/refunds')).toBe('/staff');
  });

  it('accepts /me for both roles', () => {
    expect(landing(admin, '/me')).toBe('/me');
    expect(landing(employee, '/me')).toBe('/me');
  });

  it('ignores other and protocol-relative addresses', () => {
    expect(landing(admin, '//evil.example/admin')).toBe('/admin');
    expect(landing(employee, 'https://evil.example')).toBe('/staff');
    expect(landing(employee, '/me/../admin')).toBe('/staff');
  });

  it('a temporary password always goes to the change-password page first', () => {
    expect(landing({ ...admin, mustChangePassword: true }, '/admin')).toBe(
      '/staff/change-password',
    );
  });
});
