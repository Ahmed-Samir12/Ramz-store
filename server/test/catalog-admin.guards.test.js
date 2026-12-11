import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';
import { WEEK_9_TO_5 } from './helpers/hours.js';

// Proof that EVERY catalog-admin route is protected: a table of all routes x visitor / employee /
// temporary-password staff / admin, plus a check that the table covers every route the router really has.
// The REAL app, login, guards and CSRF; only the database layer is replaced.
const mocks = vi.hoisted(() => ({
  staff: new Map(),
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
  repo: Object.fromEntries(
    [
      'listCategories',
      'findCategory',
      'createCategory',
      'updateCategory',
      'listGroups',
      'findGroup',
      'createGroup',
      'updateGroup',
      'listServices',
      'findService',
      'createService',
      'updateService',
      'listBranches',
      'findBranch',
      'createBranch',
      'updateBranch',
      'lockBranch',
      'lockService',
      'countActiveEmployees',
      'countUnfinishedTickets',
    ].map((name) => [name, vi.fn()]),
  ),
  recordAudit: vi.fn(),
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);
vi.mock('../src/modules/catalog-admin/catalog-admin.repository.js', () => mocks.repo);
// The employees admin router has its own copy of the guards and is mounted first. Replace it with an empty router,
// otherwise it would answer 401/403 for catalog paths and hide a missing guard in catalog-admin.
vi.mock('../src/modules/employees/employees.routes.js', async () => {
  const { Router } = await import('express');
  return { employeesAdminRouter: () => Router() };
});
vi.mock('../src/shared/audit.js', () => ({ recordAudit: mocks.recordAudit }));

const { createApp } = await import('../src/app.js');
const { catalogAdminRouter } = await import('../src/modules/catalog-admin/catalog-admin.routes.js');
const { hashPassword } = await import('../src/shared/password.js');

const PASSWORD = 'correct horse battery staple';
const app = createApp();
const ADMIN_PREFIX = '/api/v1/admin';

// Valid bodies, so that the ADMIN rows really succeed (a 400 would hide a missing guard from the table).
const formSchema = { fields: [] };
const resources = [
  {
    path: 'categories',
    create: { slug: 'new-category', nameAr: 'تصنيف' },
    update: { nameAr: 'اسم جديد' },
  },
  {
    path: 'service-groups',
    create: { categoryId: 1, slug: 'new-group', nameAr: 'مجموعة' },
    update: { nameAr: 'اسم جديد' },
  },
  {
    path: 'services',
    create: {
      serviceGroupId: 1,
      slug: 'new-service',
      nameAr: 'خدمة',
      descriptionAr: 'وصف الخدمة',
      pricingModel: 'FIXED',
      price: '10',
      formSchema,
    },
    update: { nameAr: 'اسم جديد' },
  },
  {
    path: 'branches',
    create: { slug: 'new-branch', nameAr: 'فرع', addressAr: 'العنوان', weeklyHours: WEEK_9_TO_5 },
    update: { nameAr: 'اسم جديد' },
  },
];

const routes = resources.flatMap(({ path, create, update }) => [
  { method: 'GET', path: `/${path}`, ok: 200 },
  { method: 'GET', path: `/${path}/:id`, ok: 200 },
  { method: 'POST', path: `/${path}`, body: create, ok: 201 },
  { method: 'PATCH', path: `/${path}/:id`, body: update, ok: 200 },
]);

const people = {};

function staffRow(id, role, mustChangePassword, hash) {
  return {
    id,
    fullName: `Staff ${id}`,
    role,
    active: true,
    branchId: 1,
    mustChangePassword,
    passwordChangedAt: null,
    createdAt: new Date(), // the 72-hour temporary-password clock starts here (T8.1)
    passwordHash: hash,
  };
}

beforeAll(async () => {
  const hash = await hashPassword(PASSWORD);
  mocks.staff.set('admin@ramz.test', staffRow(1, 'ADMIN', false, hash));
  mocks.staff.set('employee@ramz.test', staffRow(2, 'EMPLOYEE', false, hash));
  mocks.staff.set('temp-admin@ramz.test', staffRow(3, 'ADMIN', true, hash));
  mocks.staff.set('temp-employee@ramz.test', staffRow(4, 'EMPLOYEE', true, hash));
  mocks.auth.findStaffForLogin.mockImplementation(async (email) => mocks.staff.get(email) ?? null);
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const row = [...mocks.staff.values()].find((s) => s.id === id);
    if (!row) return null;
    const { passwordHash: _hash, ...safe } = row;
    return safe;
  });

  for (const [name, email] of [
    ['admin', 'admin@ramz.test'],
    ['employee', 'employee@ramz.test'],
    ['tempAdmin', 'temp-admin@ramz.test'],
    ['tempEmployee', 'temp-employee@ramz.test'],
  ]) {
    people[name] = await loginAs(app, email, PASSWORD);
    expect(people[name].res.status).toBe(200);
  }

  // A visitor has no session login, but does have a session and a valid CSRF token, so CSRF is not what stops them.
  const agent = request.agent(app);
  people.visitor = { agent, csrfToken: (await agent.get('/api/v1/csrf')).body.csrfToken };
});

beforeEach(() => {
  vi.clearAllMocks();
  const row = { id: 1, active: true };
  for (const [name, fn] of Object.entries(mocks.repo)) {
    if (name.startsWith('list')) fn.mockResolvedValue([row]);
    else if (name.startsWith('count')) fn.mockResolvedValue(0);
    else fn.mockResolvedValue(row);
  }
});

function call(person, { method, path, body }, { csrf = true } = {}) {
  const url = `${ADMIN_PREFIX}${path.replace(':id', '1')}`;
  let req = person.agent[method.toLowerCase()](url);
  if (csrf) req = req.set('X-CSRF-Token', person.csrfToken);
  return body ? req.send(body) : req.send();
}

const WRITES = ['createCategory', 'updateCategory', 'createGroup', 'updateGroup', 'createService']
  .concat(['updateService', 'createBranch', 'updateBranch'])
  .map((name) => mocks.repo[name]);
const nothingWasWritten = () => {
  for (const fn of WRITES) expect(fn).not.toHaveBeenCalled();
  expect(mocks.recordAudit).not.toHaveBeenCalled();
};

describe('catalog-admin: the table covers every route the router has', () => {
  it('lists 16 routes (4 tables x list, read, create, update) and no DELETE', () => {
    const real = catalogAdminRouter.stack
      .filter((layer) => layer.route)
      .flatMap((layer) =>
        Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${layer.route.path}`),
      )
      .sort();
    const tested = routes.map((r) => `${r.method} ${r.path}`).sort();
    expect(real).toEqual(tested);
    expect(real).toHaveLength(16);
    expect(real.some((r) => r.startsWith('DELETE'))).toBe(false);
  });

  it('puts the three guards first, once, in the right order', () => {
    const first = catalogAdminRouter.stack.slice(0, 3).map((layer) => layer.handle.name);
    expect(first).toEqual(['requireStaff', 'requirePasswordChanged', 'authorizeRole']);
    // every other layer is a route: no second copy of a guard hidden between routes
    expect(catalogAdminRouter.stack.slice(3).every((layer) => layer.route)).toBe(true);
  });
});

describe.each(routes)('$method /api/v1/admin$path', (route) => {
  it('visitor: 401', async () => {
    const res = await call(people.visitor, route);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    nothingWasWritten();
  });

  it('EMPLOYEE: 403', async () => {
    const res = await call(people.employee, route);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    nothingWasWritten();
  });

  it('admin with a temporary password: 403 PASSWORD_CHANGE_REQUIRED', async () => {
    const res = await call(people.tempAdmin, route);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    nothingWasWritten();
  });

  it('employee with a temporary password: also PASSWORD_CHANGE_REQUIRED (guard order)', async () => {
    const res = await call(people.tempEmployee, route);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });

  it('ADMIN: allowed', async () => {
    const res = await call(people.admin, route);
    expect(res.status).toBe(route.ok);
  });
});

describe('CSRF on the catalog-admin writes', () => {
  const writes = routes.filter((r) => r.method !== 'GET');

  it.each(writes)('$method $path is refused without a token, even for an ADMIN', async (route) => {
    const res = await call(people.admin, route, { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
    nothingWasWritten();
  });

  it.each(writes)('$method $path is refused with a token of another session', async (route) => {
    const res = await people.admin.agent[route.method.toLowerCase()](
      `${ADMIN_PREFIX}${route.path.replace(':id', '1')}`,
    )
      .set('X-CSRF-Token', people.employee.csrfToken)
      .send(route.body);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
    nothingWasWritten();
  });

  it('GET needs no token', async () => {
    const res = await call(people.admin, routes[0], { csrf: false });
    expect(res.status).toBe(200);
  });
});
