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
// A fresh app per test (like admin-tickets): the in-memory per-staff limiters are keyed by id, and ids restart at 1
// after every reset, so one shared app made later tests inherit earlier tests' request counts (ADR-047 added tests).
let app;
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
    confirm: (token) => withCsrf(session.agent.post('/api/v1/me/email/confirm')).send({ token }),
    cancel: () => withCsrf(session.agent.delete('/api/v1/me/email/pending')),
  };
}

const row = (id) => prisma.employee.findUniqueOrThrow({ where: { id } });
const outbox = () =>
  prisma.$queryRaw`
    SELECT kind::text AS kind, to_email AS "toEmail", template_data AS "templateData", ticket_id AS "ticketId"
    FROM email_outbox ORDER BY id`;
// The token exists only in the confirmation email (here: the outbox row the worker would send).
async function tokenFromOutbox() {
  const rows = await outbox();
  return rows.filter((r) => r.kind === 'STAFF_EMAIL_CONFIRM').at(-1)?.templateData.token;
}

integrationDescribe('personal account /me (T7.5) on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await createCatalog();
    app = createApp();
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
      pendingEmail: null,
      pendingEmailExpiresAt: null,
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

  // ADR-047 changed this test on purpose (the user asked for email verification): the email no longer changes on
  // PATCH. It changes only when the link sent to the new address is opened by the same logged-in account.
  it('changing the email needs the correct current password, then the link sent to the new address', async () => {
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
    expect(await outbox()).toEqual([]);

    const asked = await me.patch({ email: ' New@Ramz.TEST ', currentPassword: PASSWORD });
    expect(asked.status).toBe(200);
    // Nothing changes yet: the old address is still the login.
    expect(asked.body.account.email).toBe(me.staff.email);
    expect(asked.body.account.pendingEmail).toBe('new@ramz.test');
    expect(Date.parse(asked.body.account.pendingEmailExpiresAt)).toBeGreaterThan(Date.now());
    expect(JSON.stringify(asked.body)).not.toMatch(/token|hash/i);
    expect((await loginAs(app, 'new@ramz.test', PASSWORD)).res.status).toBe(401);
    expect(await auditRows('account.email_change_requested')).toHaveLength(1);

    // Two emails, same transaction: the link to the NEW address, a notice to the OLD one (masked new address).
    const rows = await outbox();
    expect(rows.map((r) => [r.kind, r.toEmail, r.ticketId])).toEqual([
      ['STAFF_EMAIL_CONFIRM', 'new@ramz.test', null],
      ['STAFF_EMAIL_CHANGE_NOTICE', me.staff.email, null],
    ]);
    expect(rows[1].templateData).toEqual({
      fullName: me.staff.fullName,
      maskedEmail: 'n***@ramz.test',
    });
    const token = rows[0].templateData.token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The database keeps only the SHA-256 of the token.
    const stored = await row(me.staff.id);
    expect(stored.emailChangeTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.emailChangeTokenHash).not.toContain(token);

    const ok = await me.confirm(token);
    expect(ok.status).toBe(200);
    expect(ok.body.account).toMatchObject({ email: 'new@ramz.test', pendingEmail: null });
    expect(await auditRows('account.update_email')).toHaveLength(1);
    const after = await row(me.staff.id);
    expect([after.pendingEmail, after.emailChangeTokenHash, after.emailChangeExpiresAt]).toEqual([
      null,
      null,
      null,
    ]);
    // The session is kept: the email is not a credential. And the new email logs in, the old one does not.
    expect((await me.get()).status).toBe(200);
    expect((await loginAs(app, 'new@ramz.test', PASSWORD)).res.status).toBe(200);
    expect((await loginAs(app, me.staff.email, PASSWORD)).res.status).toBe(401);
    // The link is single use.
    expect((await me.confirm(token)).body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');
  });

  it('a link works only for the account that asked, before it expires, and only the latest one', async () => {
    const me = await login();
    await me.patch({ email: 'first@ramz.test', currentPassword: PASSWORD });
    const first = await tokenFromOutbox();
    await me.patch({ email: 'second@ramz.test', currentPassword: PASSWORD });
    const second = await tokenFromOutbox();

    // A newer request replaces the older one: its link is dead.
    const old = await me.confirm(first);
    expect(old.status).toBe(400);
    expect(old.body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');

    // Somebody else's session with the right token changes nothing (theirs has no pending change).
    const other = await login();
    expect((await other.confirm(second)).body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');
    expect((await row(other.staff.id)).email).toBe(other.staff.email);

    // A well-formed random token is refused; a malformed one is a validation error.
    expect((await me.confirm('A'.repeat(43))).body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');
    expect((await me.confirm('short')).body.error.code).toBe('VALIDATION_ERROR');

    // Expired: refused, nothing changes.
    await prisma.employee.update({
      where: { id: me.staff.id },
      data: { emailChangeExpiresAt: new Date(Date.now() - 1000) },
    });
    expect((await me.confirm(second)).body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');
    expect((await row(me.staff.id)).email).toBe(me.staff.email);
    expect(await auditRows('account.update_email')).toHaveLength(0);
  });

  it('a pending change can be cancelled; its link then does nothing', async () => {
    const me = await login();
    await me.patch({ email: 'new@ramz.test', currentPassword: PASSWORD });
    const token = await tokenFromOutbox();
    const res = await me.cancel();
    expect(res.status).toBe(200);
    expect(res.body.account.pendingEmail).toBeNull();
    expect(await auditRows('account.email_change_cancelled')).toHaveLength(1);
    expect((await me.confirm(token)).body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');
    // Cancelling again is harmless and not audited twice.
    expect((await me.cancel()).status).toBe(200);
    expect(await auditRows('account.email_change_cancelled')).toHaveLength(1);
  });

  it('if another account takes the address before the link is opened, confirming is a 409', async () => {
    const me = await login();
    await me.patch({ email: 'race@ramz.test', currentPassword: PASSWORD });
    const token = await tokenFromOutbox();
    await createStaff(ctx, { email: 'race@ramz.test' });
    const res = await me.confirm(token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
    expect((await row(me.staff.id)).email).toBe(me.staff.email);
  });

  it('an admin changing the email ends the change the employee had waiting', async () => {
    const me = await login();
    await me.patch({ email: 'mine@ramz.test', currentPassword: PASSWORD });
    const token = await tokenFromOutbox();
    const admin = await login({ role: 'ADMIN' });
    const set = await admin.session.agent
      .patch(`/api/v1/admin/employees/${me.staff.id}`)
      .set('X-CSRF-Token', admin.session.csrfToken)
      .send({ email: 'chosen@ramz.test' });
    expect(set.status).toBe(200);
    expect((await me.confirm(token)).body.error.code).toBe('EMAIL_CONFIRMATION_INVALID');
    expect((await row(me.staff.id)).email).toBe('chosen@ramz.test');
  });

  it('confirming and cancelling need a session and the CSRF token', async () => {
    expect(
      (
        await request(app)
          .post('/api/v1/me/email/confirm')
          .send({ token: 'A'.repeat(43) })
      ).status,
    ).toBe(403);
    const me = await login();
    const noCsrf = await me.session.agent.delete('/api/v1/me/email/pending');
    expect(noCsrf.status).toBe(403);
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
