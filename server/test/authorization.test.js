import express from 'express';
import session from 'express-session';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const employees = new Map();

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));

vi.mock('../src/modules/auth/auth.repository.js', () => ({
  findStaffForSession: vi.fn(async (id) => employees.get(id) ?? null),
  findStaffForLogin: vi.fn(),
}));

const { requireAdmin, requireEmployee, requireStaff } =
  await import('../src/modules/auth/auth.middleware.js');
const { errorHandler } = await import('../src/shared/middleware/error-handler.js');

function authorizationApp() {
  const app = express();
  app.use(express.json());
  app.use(
    session({
      secret: 'test-session-secret-test-session-secret-0000',
      resave: false,
      saveUninitialized: false,
      store: new session.MemoryStore(),
    }),
  );
  app.get('/session/:id', (req, res) => {
    req.session.staffId = Number(req.params.id);
    req.session.authenticatedAt = Date.now();
    res.sendStatus(204);
  });
  app.get('/role-only-session', (req, res) => {
    req.session.role = 'ADMIN';
    req.session.authenticatedAt = Date.now();
    res.sendStatus(204);
  });
  app.get('/employee', requireStaff, requireEmployee, (req, res) => res.json({ id: req.staff.id }));
  app.post('/admin', requireStaff, requireAdmin, (req, res) => res.json({ ok: true }));
  app.get('/employee-only', requireStaff, requireEmployee, (req, res) => res.sendStatus(204));
  app.use(errorHandler);
  return app;
}

describe('staff role authorization over HTTP', () => {
  const app = authorizationApp();

  beforeEach(() => {
    employees.clear();
    employees.set(1, { id: 1, fullName: 'Employee', role: 'EMPLOYEE', active: true });
    employees.set(2, { id: 2, fullName: 'Admin', role: 'ADMIN', active: true });
    employees.set(3, { id: 3, fullName: 'Unexpected', role: 'OWNER', active: true });
    employees.set(4, { id: 4, fullName: 'Missing role', active: true });
  });

  it('rejects unauthenticated requests to employee and admin endpoints with 401', async () => {
    expect((await request(app).get('/employee')).status).toBe(401);
    expect((await request(app).post('/admin').send({})).status).toBe(401);
  });

  it('allows employees on employee routes and rejects them from admin routes', async () => {
    const browser = request.agent(app);
    await browser.get('/session/1');
    expect((await browser.get('/employee')).status).toBe(200);
    expect((await browser.post('/admin').send({ role: 'ADMIN' })).status).toBe(403);
  });

  it('does not accept role headers or body values as authorization', async () => {
    const browser = request.agent(app);
    await browser.get('/session/1');
    const res = await browser
      .post('/admin')
      .set('X-Role', 'ADMIN')
      .set('X-Staff-Role', 'ADMIN')
      .send({ role: 'ADMIN', staff: { role: 'ADMIN' } });
    expect(res.status).toBe(403);
  });

  it('allows admins on admin routes and rejects them from employee-only routes', async () => {
    const browser = request.agent(app);
    await browser.get('/session/2');
    expect((await browser.post('/admin').send({})).status).toBe(200);
    expect((await browser.get('/employee-only')).status).toBe(403);
  });

  it('rejects missing, malformed, and unexpected session roles', async () => {
    const noIdentity = request.agent(app);
    await noIdentity.get('/session/999');
    expect((await noIdentity.post('/admin').send({})).status).toBe(401);

    const unexpectedRole = request.agent(app);
    await unexpectedRole.get('/session/3');
    expect((await unexpectedRole.post('/admin').send({})).status).toBe(403);

    const missingRole = request.agent(app);
    await missingRole.get('/session/4');
    expect((await missingRole.post('/admin').send({})).status).toBe(403);

    const roleOnly = request.agent(app);
    await roleOnly.get('/role-only-session');
    // A role present in session data cannot authenticate or authorize without staffId lookup.
    expect((await roleOnly.post('/admin').send({ role: 'ADMIN' })).status).toBe(401);
  });
});
