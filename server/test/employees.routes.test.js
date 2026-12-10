import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';

// The REAL app, the REAL login (CSRF, validation, throttle, argon2, sessions), the REAL guards.
// Only the database layer is replaced, so these tests need no Postgres and no Redis.
const mocks = vi.hoisted(() => ({
  staff: new Map(),
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
  repo: {
    listEmployees: vi.fn(),
    findEmployeeById: vi.fn(),
    findActiveBranch: vi.fn(),
    createEmployee: vi.fn(),
    updateEmployee: vi.fn(),
    setActive: vi.fn(),
    countOpenTickets: vi.fn(),
    setTemporaryPassword: vi.fn(),
  },
  recordAudit: vi.fn(),
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);
vi.mock('../src/modules/employees/employees.repository.js', () => mocks.repo);
vi.mock('../src/shared/audit.js', () => ({ recordAudit: mocks.recordAudit }));

const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/shared/password.js');

const PASSWORD = 'correct horse battery staple';
const hash = await hashPassword(PASSWORD);

function staffRow(id, role, overrides = {}) {
  return {
    id,
    fullName: `Staff ${id}`,
    role,
    active: true,
    branchId: 1,
    mustChangePassword: false,
    passwordChangedAt: null,
    createdAt: new Date(), // the 72-hour temporary-password clock starts here (T8.1)
    passwordHash: hash,
    ...overrides,
  };
}

const app = createApp();
let admin;
let employee;

const sara = {
  id: 7,
  fullName: 'Sara',
  email: 'sara@ramz.test',
  role: 'EMPLOYEE',
  active: true,
  branchId: 1,
  maxOpenTickets: 3,
  mustChangePassword: true,
  _count: { tickets: 0 },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff.clear();
  mocks.staff.set('admin@ramz.test', staffRow(1, 'ADMIN'));
  mocks.staff.set('employee@ramz.test', staffRow(2, 'EMPLOYEE'));
  mocks.staff.set('temp@ramz.test', staffRow(3, 'ADMIN', { mustChangePassword: true }));

  mocks.auth.findStaffForLogin.mockImplementation(async (email) => mocks.staff.get(email) ?? null);
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const row = [...mocks.staff.values()].find((s) => s.id === id);
    if (!row) return null;
    const { passwordHash: _hash, ...safe } = row; // like the real select: never the hash
    return safe;
  });

  mocks.repo.findActiveBranch.mockResolvedValue({ id: 1 });
  mocks.repo.countOpenTickets.mockResolvedValue(0);
  mocks.repo.listEmployees.mockResolvedValue([]);
  mocks.repo.findEmployeeById.mockResolvedValue(sara);
  mocks.repo.createEmployee.mockResolvedValue(sara);
});

async function loginAdmin() {
  admin = await loginAs(app, 'admin@ramz.test', PASSWORD);
  expect(admin.res.status).toBe(200);
}
async function loginEmployee() {
  employee = await loginAs(app, 'employee@ramz.test', PASSWORD);
  expect(employee.res.status).toBe(200);
}

const validCreate = { fullName: 'Sara', email: 'Sara@Ramz.test', branchId: 1 };

describe('who may reach /api/v1/admin/employees', () => {
  it('rejects a visitor who is not logged in with 401', async () => {
    const res = await request(app).get('/api/v1/admin/employees');
    expect(res.status).toBe(401);
  });

  it('rejects an EMPLOYEE with 403 on every route', async () => {
    await loginEmployee();
    const { agent, csrfToken } = employee;
    const h = { 'X-CSRF-Token': csrfToken };

    expect((await agent.get('/api/v1/admin/employees')).status).toBe(403);
    expect((await agent.get('/api/v1/admin/employees/7')).status).toBe(403);
    expect((await agent.post('/api/v1/admin/employees').set(h).send(validCreate)).status).toBe(403);
    expect(
      (await agent.patch('/api/v1/admin/employees/7').set(h).send({ fullName: 'Ab' })).status,
    ).toBe(403);
    expect((await agent.post('/api/v1/admin/employees/7/deactivate').set(h).send({})).status).toBe(
      403,
    );
    expect((await agent.post('/api/v1/admin/employees/7/activate').set(h).send({})).status).toBe(
      403,
    );
    expect(
      (await agent.post('/api/v1/admin/employees/7/reset-password').set(h).send({})).status,
    ).toBe(403);

    expect(mocks.repo.createEmployee).not.toHaveBeenCalled();
    expect(mocks.repo.setActive).not.toHaveBeenCalled();
  });

  it('does not let a body field make an EMPLOYEE an admin', async () => {
    await loginEmployee();
    const res = await employee.agent
      .post('/api/v1/admin/employees')
      .set('X-CSRF-Token', employee.csrfToken)
      .send({ ...validCreate, role: 'ADMIN' });
    expect(res.status).toBe(403);
  });

  it('blocks an admin who still has a temporary password (403 PASSWORD_CHANGE_REQUIRED)', async () => {
    const temp = await loginAs(app, 'temp@ramz.test', PASSWORD);
    expect(temp.res.status).toBe(200);
    expect(temp.res.body.staff.mustChangePassword).toBe(true);

    const res = await temp.agent.get('/api/v1/admin/employees');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('rejects a POST without a CSRF token', async () => {
    await loginAdmin();
    const res = await admin.agent.post('/api/v1/admin/employees').send(validCreate);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
    expect(mocks.repo.createEmployee).not.toHaveBeenCalled();
  });

  it('locks out an employee the moment they are deactivated', async () => {
    await loginEmployee();
    expect((await employee.agent.get('/api/v1/staff/me')).status).toBe(200);
    mocks.staff.get('employee@ramz.test').active = false;
    expect((await employee.agent.get('/api/v1/staff/me')).status).toBe(401);
  });
});

describe('list and read', () => {
  it('lists employees without any password data', async () => {
    mocks.repo.listEmployees.mockResolvedValue([{ ...sara, _count: { tickets: 2 } }]);
    await loginAdmin();
    const res = await admin.agent.get('/api/v1/admin/employees');
    expect(res.status).toBe(200);
    expect(res.body.employees[0].openTickets).toBe(2);
    expect(res.body.employees[0]).not.toHaveProperty('_count');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);
  });

  it('answers 404 for an unknown id and 400 for a malformed id', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue(null);
    await loginAdmin();
    expect((await admin.agent.get('/api/v1/admin/employees/999')).status).toBe(404);
    expect((await admin.agent.get('/api/v1/admin/employees/abc')).status).toBe(400);
    expect((await admin.agent.get('/api/v1/admin/employees/-1')).status).toBe(400);
  });
});

describe('POST /api/v1/admin/employees', () => {
  it('creates an employee and returns the one-time password exactly once', async () => {
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees')
      .set('X-CSRF-Token', admin.csrfToken)
      .send(validCreate);

    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(res.body.employee).not.toHaveProperty('passwordHash');

    const saved = mocks.repo.createEmployee.mock.calls[0][0];
    expect(saved.email).toBe('sara@ramz.test'); // cleaned to lower case by the schema
    expect(saved.role).toBe('EMPLOYEE');
    expect(saved.maxOpenTickets).toBe(3); // the default
    expect(saved.mustChangePassword).toBe(true);
    expect(saved.passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(mocks.recordAudit.mock.calls)).not.toContain(res.body.temporaryPassword);
  });

  it.each([
    ['a role field', { ...validCreate, role: 'ADMIN' }],
    ['a password field', { ...validCreate, password: 'whatever-123456' }],
    ['an active field', { ...validCreate, active: true }],
    ['a bad email', { ...validCreate, email: 'not-an-email' }],
    ['a short name', { ...validCreate, fullName: 'A' }],
    ['capacity 0', { ...validCreate, maxOpenTickets: 0 }],
    ['capacity 21', { ...validCreate, maxOpenTickets: 21 }],
    ['a text branch id', { ...validCreate, branchId: '1' }],
    ['no branch', { fullName: 'Sara', email: 'sara@ramz.test' }],
  ])('rejects %s with 400 and saves nothing', async (_name, body) => {
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees')
      .set('X-CSRF-Token', admin.csrfToken)
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(mocks.repo.createEmployee).not.toHaveBeenCalled();
  });

  it('answers 409 EMAIL_TAKEN for a duplicate email', async () => {
    mocks.repo.createEmployee.mockRejectedValue(Object.assign(new Error('x'), { code: 'P2002' }));
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees')
      .set('X-CSRF-Token', admin.csrfToken)
      .send(validCreate);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });
});

describe('PATCH /api/v1/admin/employees/:id', () => {
  it('updates allowed fields', async () => {
    mocks.repo.updateEmployee.mockResolvedValue({ ...sara, fullName: 'Sara N', maxOpenTickets: 5 });
    await loginAdmin();
    const res = await admin.agent
      .patch('/api/v1/admin/employees/7')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ fullName: 'Sara N', maxOpenTickets: 5 });
    expect(res.status).toBe(200);
    expect(mocks.repo.updateEmployee.mock.calls[0][1]).toEqual({
      fullName: 'Sara N',
      maxOpenTickets: 5,
    });
  });

  it.each([
    ['an empty body', {}],
    ['a role', { role: 'ADMIN' }],
    ['an active flag', { active: false }],
    ['a password hash', { passwordHash: 'x' }],
  ])('rejects %s with 400', async (_name, body) => {
    await loginAdmin();
    const res = await admin.agent
      .patch('/api/v1/admin/employees/7')
      .set('X-CSRF-Token', admin.csrfToken)
      .send(body);
    expect(res.status).toBe(400);
    expect(mocks.repo.updateEmployee).not.toHaveBeenCalled();
  });
});

describe('deactivate, activate, reset password', () => {
  it('refuses to deactivate an employee with open tickets (409) and does not audit', async () => {
    mocks.repo.countOpenTickets.mockResolvedValue(2);
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees/7/deactivate')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMPLOYEE_HAS_OPEN_TICKETS');
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('deactivates an employee with no open tickets', async () => {
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees/7/deactivate')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.employee.active).toBe(false);
  });

  it('refuses to touch another admin (403 ADMIN_ACCOUNT_PROTECTED)', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue({
      ...sara,
      id: 2,
      role: 'ADMIN',
      branchId: null,
    });
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees/2/deactivate')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ADMIN_ACCOUNT_PROTECTED');
  });

  it('resets a password and returns a new one-time password', async () => {
    await loginAdmin();
    const res = await admin.agent
      .post('/api/v1/admin/employees/7/reset-password')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(mocks.repo.setTemporaryPassword.mock.calls[0][1]).toMatch(/^\$argon2id\$/);
  });
});

// T8.1: a stolen admin session cannot create accounts or reset passwords in bulk.
describe('write limit per admin (T8.1)', () => {
  it('allows 30 writes in 15 minutes, then answers 429; reads still work', async () => {
    const fresh = createApp(); // its own limiter counters
    const { agent, csrfToken } = await loginAs(fresh, 'admin@ramz.test', PASSWORD);
    const h = { 'X-CSRF-Token': csrfToken };
    for (let i = 0; i < 30; i += 1) {
      expect((await agent.post('/api/v1/admin/employees/7/deactivate').set(h)).status).not.toBe(
        429,
      );
    }
    const blocked = await agent.post('/api/v1/admin/employees/7/reset-password').set(h);
    expect(blocked.status).toBe(429);
    expect(mocks.repo.setTemporaryPassword).not.toHaveBeenCalled();
    expect((await agent.get('/api/v1/admin/employees')).status).toBe(200);
  });
});
