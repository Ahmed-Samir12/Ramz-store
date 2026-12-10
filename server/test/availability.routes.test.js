import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';

const mocks = vi.hoisted(() => ({
  staff: new Map(),
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
  repo: {
    lockOwnEmployee: vi.fn(),
    markSeen: vi.fn(),
    setPreference: vi.fn(),
    readOwnPresence: vi.fn(),
    listActiveBranches: vi.fn(),
    listBoardEmployees: vi.fn(),
    countWaitingByBranch: vi.fn(),
  },
  requestAssignment: vi.fn(),
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);
vi.mock('../src/modules/availability/availability.repository.js', () => mocks.repo);
vi.mock('../src/modules/tickets/assignment.trigger.js', () => ({
  requestAssignment: mocks.requestAssignment,
}));

const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/shared/password.js');

const PASSWORD = 'correct horse battery staple';
const hash = await hashPassword(PASSWORD);
const app = createApp();

const row = (id, role, over = {}) => ({
  id,
  fullName: `Staff ${id}`,
  role,
  active: true,
  branchId: 1,
  mustChangePassword: false,
  passwordChangedAt: null,
  createdAt: new Date(), // the 72-hour temporary-password clock starts here (T8.1)
  passwordHash: hash,
  ...over,
});

let admin;
let employee;

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.staff.clear();
  mocks.staff.set('admin@ramz.test', row(1, 'ADMIN'));
  mocks.staff.set('employee@ramz.test', row(2, 'EMPLOYEE'));
  mocks.staff.set('temp@ramz.test', row(3, 'EMPLOYEE', { mustChangePassword: true }));
  mocks.auth.findStaffForLogin.mockImplementation(async (email) => mocks.staff.get(email) ?? null);
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const found = [...mocks.staff.values()].find((s) => s.id === id);
    if (!found) return null;
    const { passwordHash: _hash, ...safe } = found;
    return safe;
  });

  mocks.repo.lockOwnEmployee.mockResolvedValue({
    branchId: 1,
    availabilityPref: 'AVAILABLE',
    wasOffline: true,
  });
  mocks.repo.readOwnPresence.mockResolvedValue({
    branchId: 1,
    availabilityPref: 'AVAILABLE',
    maxOpenTickets: 3,
    online: true,
    openCount: 1,
  });
  mocks.repo.listActiveBranches.mockResolvedValue([{ id: 1, nameAr: 'فرع' }]);
  mocks.repo.listBoardEmployees.mockResolvedValue([]);
  mocks.repo.countWaitingByBranch.mockResolvedValue([]);

  admin = await loginAs(app, 'admin@ramz.test', PASSWORD);
  employee = await loginAs(app, 'employee@ramz.test', PASSWORD);
});

const post = (who, path, body = {}) =>
  who.agent.post(path).set('X-CSRF-Token', who.csrfToken).send(body);

describe('who may reach the presence routes', () => {
  it('a visitor gets 401, an admin 403, a temporary-password employee PASSWORD_CHANGE_REQUIRED', async () => {
    const visitor = request.agent(app);
    const { body } = await visitor.get('/api/v1/csrf');
    const anonymous = await visitor
      .post('/api/v1/staff/heartbeat')
      .set('X-CSRF-Token', body.csrfToken)
      .send({});
    expect(anonymous.status).toBe(401);

    expect((await post(admin, '/api/v1/staff/heartbeat')).status).toBe(403);
    expect((await post(admin, '/api/v1/staff/presence', { pref: 'AWAY' })).status).toBe(403);

    const temp = await loginAs(app, 'temp@ramz.test', PASSWORD);
    const res = await post(temp, '/api/v1/staff/heartbeat');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect(mocks.repo.markSeen).not.toHaveBeenCalled();
  });

  it('needs the CSRF token', async () => {
    const res = await employee.agent.post('/api/v1/staff/heartbeat').send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });
});

describe('POST /staff/heartbeat', () => {
  it('stamps the employee seen, answers with the presence, and requests assignment after coming back online', async () => {
    const res = await post(employee, '/api/v1/staff/heartbeat');

    expect(res.status).toBe(200);
    expect(res.body.presence).toEqual({
      status: 'busy',
      pref: 'AVAILABLE',
      openTickets: 1,
      capacity: 3,
    });
    expect(mocks.repo.markSeen).toHaveBeenCalledWith(2, {}); // the id comes from the session
    expect(mocks.requestAssignment).toHaveBeenCalledWith(1);
  });

  it('does not request assignment for an employee who was already online, or who is away', async () => {
    mocks.repo.lockOwnEmployee.mockResolvedValue({
      branchId: 1,
      availabilityPref: 'AVAILABLE',
      wasOffline: false,
    });
    await post(employee, '/api/v1/staff/heartbeat');
    mocks.repo.lockOwnEmployee.mockResolvedValue({
      branchId: 1,
      availabilityPref: 'AWAY',
      wasOffline: true,
    });
    await post(employee, '/api/v1/staff/heartbeat');
    expect(mocks.requestAssignment).not.toHaveBeenCalled();
  });

  it('answers 401 when the account was deactivated since the session check', async () => {
    mocks.repo.lockOwnEmployee.mockResolvedValue(null);
    expect((await post(employee, '/api/v1/staff/heartbeat')).status).toBe(401);
  });
});

describe('POST /staff/presence', () => {
  it('saves the preference and requests assignment when switching to AVAILABLE only', async () => {
    expect((await post(employee, '/api/v1/staff/presence', { pref: 'AWAY' })).status).toBe(200);
    expect(mocks.repo.setPreference).toHaveBeenCalledWith(2, 'AWAY', {});
    expect(mocks.requestAssignment).not.toHaveBeenCalled();

    await post(employee, '/api/v1/staff/presence', { pref: 'AVAILABLE' });
    expect(mocks.requestAssignment).toHaveBeenCalledWith(1);
  });

  it.each([
    ['an unknown value', { pref: 'BUSY' }],
    ['no value', {}],
    ['an employee id (it must never come from the body)', { pref: 'AWAY', employeeId: 5 }],
    ['a lower-case value', { pref: 'away' }],
  ])('rejects %s with 400 and saves nothing', async (_name, body) => {
    const res = await post(employee, '/api/v1/staff/presence', body);
    expect(res.status).toBe(400);
    expect(mocks.repo.setPreference).not.toHaveBeenCalled();
  });
});

describe('GET /admin/availability', () => {
  it('is for admins only', async () => {
    expect((await employee.agent.get('/api/v1/admin/availability')).status).toBe(403);
    expect((await admin.agent.get('/api/v1/admin/availability')).status).toBe(200);
  });

  it('returns branches with counts, waiting tickets and employees, and no personal data', async () => {
    mocks.repo.listBoardEmployees.mockResolvedValue([
      {
        id: 7,
        fullName: 'سارة',
        branchId: 1,
        capacity: 3,
        availabilityPref: 'AVAILABLE',
        online: true,
        lastSeenAgoSeconds: 12,
        openTickets: 0,
      },
      {
        id: 8,
        fullName: 'خالد',
        branchId: 1,
        capacity: 1,
        availabilityPref: 'AVAILABLE',
        online: true,
        lastSeenAgoSeconds: 5,
        openTickets: 1,
      },
      {
        id: 9,
        fullName: 'منى',
        branchId: 1,
        capacity: 3,
        availabilityPref: 'AWAY',
        online: false,
        lastSeenAgoSeconds: null,
        openTickets: 0,
      },
    ]);
    mocks.repo.countWaitingByBranch.mockResolvedValue([
      { branchId: 1, waiting: 3, waitingLong: 1 },
    ]);

    const res = await admin.agent.get('/api/v1/admin/availability');

    const [branch] = res.body.branches;
    expect(branch).toMatchObject({ id: 1, waiting: 3, waitingLong: 1 });
    expect(branch.counts).toEqual({ idle: 1, busy: 0, at_capacity: 1, away: 0, offline: 1 });
    expect(branch.employees.map((e) => [e.fullName, e.status])).toEqual([
      ['سارة', 'idle'],
      ['خالد', 'at_capacity'],
      ['منى', 'offline'],
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/email|phone|passwordHash/i);
  });
});
