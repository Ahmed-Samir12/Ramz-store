import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';

// Real app and real login; only the database layer is replaced by a small in-memory "table".
const mocks = vi.hoisted(() => ({
  rows: new Map(), // id -> employee row (hash included, like the table)
  auth: {
    findStaffForLogin: vi.fn(),
    findStaffForSession: vi.fn(),
    findStaffForPasswordChange: vi.fn(),
    updateOwnPassword: vi.fn(),
  },
  recordAudit: vi.fn(),
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);
vi.mock('../src/shared/audit.js', () => ({ recordAudit: mocks.recordAudit }));

const { createApp } = await import('../src/app.js');
const { hashPassword, verifyPassword } = await import('../src/shared/password.js');

const TEMP = 'temporary-password-123';
const NEW = 'a brand new password 456';
const app = createApp();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.rows.clear();
  mocks.rows.set(5, {
    id: 5,
    email: 'new@ramz.test',
    fullName: 'New Employee',
    role: 'EMPLOYEE',
    active: true,
    branchId: 1,
    mustChangePassword: true,
    passwordChangedAt: null,
    createdAt: new Date(), // the 72-hour temporary-password clock starts here (T8.1)
    passwordHash: await hashPassword(TEMP),
  });

  const byEmail = (email) => [...mocks.rows.values()].find((r) => r.email === email) ?? null;
  mocks.auth.findStaffForLogin.mockImplementation(async (email) => byEmail(email));
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const row = mocks.rows.get(id);
    if (!row) return null;
    const { passwordHash: _hash, ...safe } = row;
    return safe;
  });
  mocks.auth.findStaffForPasswordChange.mockImplementation(
    async (id) => mocks.rows.get(id) ?? null,
  );
  mocks.auth.updateOwnPassword.mockImplementation(async (id, passwordHash) => {
    Object.assign(mocks.rows.get(id), {
      passwordHash,
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    });
  });
});

const change = (session, body) =>
  session.agent
    .post('/api/v1/staff/change-password')
    .set('X-CSRF-Token', session.csrfToken)
    .send(body);

describe('forced password change on first login', () => {
  it('lets a temporary-password account change its password', async () => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    expect(session.res.body.staff.mustChangePassword).toBe(true);

    expect((await session.agent.get('/api/v1/staff/me')).status).toBe(200);
    const res = await change(session, { currentPassword: TEMP, newPassword: NEW });
    expect(res.status).toBe(200);
    expect(res.body.csrfToken.length).toBeGreaterThan(20);
    expect(await verifyPassword(mocks.rows.get(5).passwordHash, NEW)).toBe(true);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      {},
      { actorId: 5, action: 'staff.change_password', targetId: 5 },
    );
  });

  it('keeps this browser logged in with a fresh session and token, and clears the flag', async () => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    await sleep(10);
    const res = await change(session, { currentPassword: TEMP, newPassword: NEW });
    expect(res.status).toBe(200);

    const me = await session.agent.get('/api/v1/staff/me');
    expect(me.status).toBe(200);
    expect(me.body.staff.mustChangePassword).toBe(false);

    // The NEW csrf token works for the next POST (the old one died with the old session id).
    const again = await session.agent
      .post('/api/v1/staff/change-password')
      .set('X-CSRF-Token', res.body.csrfToken)
      .send({ currentPassword: NEW, newPassword: 'yet another password 789' });
    expect(again.status).toBe(200);
  });

  it('kills every OTHER session of the same account (for example a thief with the temporary password)', async () => {
    const mine = await loginAs(app, 'new@ramz.test', TEMP);
    const thief = await loginAs(app, 'new@ramz.test', TEMP);
    expect((await thief.agent.get('/api/v1/staff/me')).status).toBe(200);

    await sleep(10);
    expect((await change(mine, { currentPassword: TEMP, newPassword: NEW })).status).toBe(200);

    expect((await thief.agent.get('/api/v1/staff/me')).status).toBe(401);
    expect((await mine.agent.get('/api/v1/staff/me')).status).toBe(200);
  });

  it('the old password stops working and the new one logs in', async () => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    await change(session, { currentPassword: TEMP, newPassword: NEW });

    expect((await loginAs(app, 'new@ramz.test', TEMP)).res.status).toBe(401);
    const fresh = await loginAs(app, 'new@ramz.test', NEW);
    expect(fresh.res.status).toBe(200);
    expect(fresh.res.body.staff.mustChangePassword).toBe(false);
  });
});

describe('rejections', () => {
  it('rejects a wrong current password with a field error and changes nothing', async () => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    const res = await change(session, { currentPassword: 'wrong-password-000', newPassword: NEW });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0]).toMatchObject({ path: 'currentPassword', code: 'incorrect' });
    expect(mocks.auth.updateOwnPassword).not.toHaveBeenCalled();
    expect(mocks.rows.get(5).mustChangePassword).toBe(true);
  });

  it('rejects typing the temporary password again as the new password', async () => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    const res = await change(session, { currentPassword: TEMP, newPassword: TEMP });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0]).toMatchObject({
      path: 'newPassword',
      code: 'same_as_current',
    });
    expect(mocks.auth.updateOwnPassword).not.toHaveBeenCalled();
  });

  it.each([
    ['a too short new password', { currentPassword: TEMP, newPassword: 'short' }],
    ['a too long new password', { currentPassword: TEMP, newPassword: 'x'.repeat(201) }],
    ['a missing current password', { newPassword: NEW }],
    ['extra fields', { currentPassword: TEMP, newPassword: NEW, role: 'ADMIN' }],
  ])('rejects %s with 400', async (_name, body) => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    const res = await change(session, body);
    expect(res.status).toBe(400);
    expect(mocks.auth.updateOwnPassword).not.toHaveBeenCalled();
  });

  it('requires a login (401) and a CSRF token (403)', async () => {
    const session = await loginAs(app, 'new@ramz.test', TEMP);
    const noToken = await session.agent
      .post('/api/v1/staff/change-password')
      .send({ currentPassword: TEMP, newPassword: NEW });
    expect(noToken.status).toBe(403);

    const { default: request } = await import('supertest');
    const anonymous = request.agent(app);
    const { body } = await anonymous.get('/api/v1/csrf');
    const res = await anonymous
      .post('/api/v1/staff/change-password')
      .set('X-CSRF-Token', body.csrfToken)
      .send({ currentPassword: TEMP, newPassword: NEW });
    expect(res.status).toBe(401);
  });
});
