import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { isArgon2idHash, verifyPassword } from '../../src/shared/password.js';
import { auditRows, createCatalog, createStaff, PASSWORD } from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

const { createApp } = await import('../../src/app.js');

// T7.5 personal account (ADR-046) through the real app, login, CSRF and Postgres: GET/PATCH /api/v1/me, and the
// existing POST /api/v1/staff/change-password used by the /me page.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const app = createApp();
const NEW_PASSWORD = 'a brand new passphrase 42';
let ctx;

async function login(over = {}) {
  const staff = await createStaff(ctx, over);
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  const withCsrf = (req) => req.set('X-CSRF-Token', session.csrfToken);
  return {
    staff,
    session,
    get: () => session.agent.get('/api/v1/me'),
    patch: (body) => withCsrf(session.agent.patch('/api/v1/me')).send(body),
  };
}

const row = (id) => prisma.employee.findUniqueOrThrow({ where: { id } });

integrationDescribe('personal account /me (T7.5) on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await createCatalog();
  });

  it('an employee reads their own safe profile, with branch and capacity', async () => {
    const me = await login();
    const res = await me.get();
    expect(res.status).toBe(200);
    expect(res.body.account).toEqual({
      id: me.staff.id,
      fullName: me.staff.fullName,
      email: me.staff.email,
      role: 'EMPLOYEE',
      active: true,
      branch: { id: ctx.branch.id, nameAr: ctx.branch.nameAr },
      maxOpenTickets: 3,
      createdAt: expect.any(String),
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('$argon2');
    expect(text).not.toMatch(/password|session|lastSeen|failedLogin/i);
  });

  it('an admin reads their own profile (no branch, no capacity)', async () => {
    const me = await login({ role: 'ADMIN' });
    const res = await me.get();
    expect(res.status).toBe(200);
    expect(res.body.account).toMatchObject({ role: 'ADMIN', branch: null, maxOpenTickets: null });
  });

  it('both roles can change their own name; it is audited without the value', async () => {
    for (const role of ['EMPLOYEE', 'ADMIN']) {
      const me = await login({ role });
      const res = await me.patch({ fullName: '  اسم جديد  ' });
      expect(res.status, role).toBe(200);
      expect(res.body.account.fullName).toBe('اسم جديد');
      expect((await row(me.staff.id)).fullName).toBe('اسم جديد');
    }
    const audits = await auditRows('account.update_name');
    expect(audits).toHaveLength(2);
    for (const audit of audits) {
      expect(Object.values(audit).map(String).join(' ')).not.toContain('اسم جديد');
    }
  });

  it('changing the email needs the correct current password', async () => {
    const me = await login();
    const missing = await me.patch({ email: 'new@ramz.test' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0]).toMatchObject({
      path: 'currentPassword',
      code: 'required',
    });

    const wrong = await me.patch({ email: 'new@ramz.test', currentPassword: 'not the password' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details[0]).toMatchObject({
      path: 'currentPassword',
      code: 'incorrect',
    });
    expect((await row(me.staff.id)).email).toBe(me.staff.email);

    const ok = await me.patch({ email: ' New@Ramz.TEST ', currentPassword: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.account.email).toBe('new@ramz.test');
    expect(await auditRows('account.update_email')).toHaveLength(1);
    // The session is kept: the email is not a credential.
    expect((await me.get()).status).toBe(200);
    // And the new email logs in.
    expect((await loginAs(app, 'new@ramz.test', PASSWORD)).res.status).toBe(200);
  });

  it('an email already used by another account is a 409, nothing changes', async () => {
    const other = await createStaff(ctx);
    const me = await login();
    const res = await me.patch({ email: other.email, currentPassword: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
    expect((await row(me.staff.id)).email).toBe(me.staff.email);
  });

  it('refuses role, branch, status, capacity, password and id fields (no mass assignment)', async () => {
    const otherBranch = await prisma.branch.create({
      data: { slug: 'b9', nameAr: 'فرع ٩', addressAr: 'ع', workingHours: '9-5' },
    });
    const me = await login();
    const attempts = [
      { role: 'ADMIN' },
      { branchId: otherBranch.id },
      { active: false },
      { maxOpenTickets: 20 },
      { mustChangePassword: false },
      { password: 'x'.repeat(20) },
      { passwordHash: 'x' },
      { newPassword: NEW_PASSWORD, currentPassword: PASSWORD },
      { id: me.staff.id + 1, fullName: 'hijack' },
      { fullName: 'ok', role: 'ADMIN' },
      {},
    ];
    for (const body of attempts) {
      const res = await me.patch(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const after = await row(me.staff.id);
    expect(after).toMatchObject({
      role: 'EMPLOYEE',
      branchId: ctx.branch.id,
      active: true,
      maxOpenTickets: 3,
      fullName: me.staff.fullName,
      passwordHash: me.staff.passwordHash,
    });
  });

  it('edits only the logged-in account: another employee is never touched', async () => {
    const victim = await createStaff(ctx);
    const me = await login();
    await me.patch({ fullName: 'أنا فقط' });
    expect((await row(victim.id)).fullName).toBe(victim.fullName);
    // There is no /me/:id route.
    const res = await me.session.agent
      .patch(`/api/v1/me/${victim.id}`)
      .set('X-CSRF-Token', me.session.csrfToken)
      .send({ fullName: 'x' });
    expect(res.status).toBe(404);
    expect((await row(victim.id)).fullName).toBe(victim.fullName);
  });

  it('visitors get 401; a PATCH without CSRF is refused; a temporary password must be changed first', async () => {
    expect((await request(app).get('/api/v1/me')).status).toBe(401);
    const me = await login();
    const noCsrf = await me.session.agent.patch('/api/v1/me').send({ fullName: 'بدون' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');
    expect((await row(me.staff.id)).fullName).toBe(me.staff.fullName);

    const temp = await login({ mustChangePassword: true });
    const res = await temp.get();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  describe('changing the password from /me (existing endpoint, ADR-020/021)', () => {
    it('hashes the new password, keeps this session and ends every other one', async () => {
      const me = await login();
      const otherDevice = await loginAs(app, me.staff.email, PASSWORD);
      expect((await otherDevice.agent.get('/api/v1/me')).status).toBe(200);

      const res = await me.session.agent
        .post('/api/v1/staff/change-password')
        .set('X-CSRF-Token', me.session.csrfToken)
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain('$argon2');

      const stored = (await row(me.staff.id)).passwordHash;
      expect(isArgon2idHash(stored)).toBe(true);
      expect(stored).not.toContain(NEW_PASSWORD);
      expect(await verifyPassword(stored, NEW_PASSWORD)).toBe(true);

      expect((await me.session.agent.get('/api/v1/me')).status).toBe(200); // this browser stays in
      expect((await otherDevice.agent.get('/api/v1/me')).status).toBe(401); // the other one is out
      expect((await loginAs(app, me.staff.email, PASSWORD)).res.status).toBe(401);
      expect((await loginAs(app, me.staff.email, NEW_PASSWORD)).res.status).toBe(200);
    });

    it('refuses a wrong current password and changes nothing', async () => {
      const me = await login();
      const res = await me.session.agent
        .post('/api/v1/staff/change-password')
        .set('X-CSRF-Token', me.session.csrfToken)
        .send({ currentPassword: 'wrong wrong wrong', newPassword: NEW_PASSWORD });
      expect(res.status).toBe(400);
      expect(res.body.error.details[0]).toMatchObject({
        path: 'currentPassword',
        code: 'incorrect',
      });
      expect((await row(me.staff.id)).passwordHash).toBe(me.staff.passwordHash);
    });

    it('logout still ends the session', async () => {
      const me = await login();
      const out = await me.session.agent
        .post('/api/v1/staff/logout')
        .set('X-CSRF-Token', me.session.csrfToken)
        .send({});
      expect(out.status).toBe(204);
      expect((await me.session.agent.get('/api/v1/me')).status).toBe(401);
    });
  });
});
