import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs } from './helpers/staff-login.js';
import { WEEK_9_TO_5 } from './helpers/hours.js';

// The REAL app, the REAL login, the REAL guards and the REAL validation. Only the database layer is replaced,
// so these tests need no Postgres and no Redis.
const mocks = vi.hoisted(() => ({
  staff: new Map(),
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
  repo: {
    listCategories: vi.fn(),
    listGroups: vi.fn(),
    listServices: vi.fn(),
    listBranches: vi.fn(),
    findCategory: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    findGroup: vi.fn(),
    createGroup: vi.fn(),
    updateGroup: vi.fn(),
    findService: vi.fn(),
    createService: vi.fn(),
    updateService: vi.fn(),
    findBranch: vi.fn(),
    createBranch: vi.fn(),
    updateBranch: vi.fn(),
    lockBranch: vi.fn(),
    markHoursWriter: vi.fn(),
    lockService: vi.fn(),
    countActiveEmployees: vi.fn(),
    countUnfinishedTickets: vi.fn(),
  },
  recordAudit: vi.fn(),
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/auth/auth.repository.js', () => mocks.auth);
vi.mock('../src/modules/catalog-admin/catalog-admin.repository.js', () => mocks.repo);
vi.mock('../src/shared/audit.js', () => ({ recordAudit: mocks.recordAudit }));

const { createApp } = await import('../src/app.js');
const { hashPassword } = await import('../src/shared/password.js');

const PASSWORD = 'correct horse battery staple';
const hash = await hashPassword(PASSWORD);
const app = createApp();

function staffRow(id, role) {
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
  };
}

const form = {
  fields: [
    { name: 'copies', label: 'عدد النسخ', type: 'number', required: true, min: 1, max: 500 },
  ],
};
const perUnitForm = {
  fields: [
    { name: 'quantity', label: 'عدد النسخ', type: 'number', required: true, min: 1, max: 500 },
  ],
};
const newService = {
  serviceGroupId: 1,
  slug: 'copy-service',
  nameAr: 'خدمة التصوير',
  descriptionAr: 'وصف الخدمة',
  pricingModel: 'FIXED',
  price: '25.50',
  requiredDocsAr: ['الهوية'],
  formSchema: form,
};

let admin;
let employee;

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.staff.clear();
  mocks.staff.set('admin@ramz.test', staffRow(1, 'ADMIN'));
  mocks.staff.set('employee@ramz.test', staffRow(2, 'EMPLOYEE'));
  mocks.auth.findStaffForLogin.mockImplementation(async (email) => mocks.staff.get(email) ?? null);
  mocks.auth.findStaffForSession.mockImplementation(async (id) => {
    const row = [...mocks.staff.values()].find((s) => s.id === id);
    if (!row) return null;
    const { passwordHash: _hash, ...safe } = row;
    return safe;
  });

  mocks.repo.findCategory.mockResolvedValue({ id: 1, active: true });
  mocks.repo.findGroup.mockResolvedValue({ id: 1, active: true });
  mocks.repo.findService.mockResolvedValue({ id: 5, active: true });
  mocks.repo.createService.mockResolvedValue({ id: 5, slug: 'copy-service' });
  mocks.repo.updateService.mockResolvedValue({ id: 5 });
  mocks.repo.findBranch.mockResolvedValue({ id: 3, active: true });
  mocks.repo.updateBranch.mockResolvedValue({ id: 3 });
  mocks.repo.countActiveEmployees.mockResolvedValue(0);
  mocks.repo.countUnfinishedTickets.mockResolvedValue(0);

  admin = await loginAs(app, 'admin@ramz.test', PASSWORD);
  employee = await loginAs(app, 'employee@ramz.test', PASSWORD);
  expect(admin.res.status).toBe(200);
  expect(employee.res.status).toBe(200);
});

const asAdmin = (method, path) => admin.agent[method](path).set('X-CSRF-Token', admin.csrfToken);

describe('who may reach the catalog admin routes', () => {
  const routes = [
    ['get', '/api/v1/admin/categories'],
    ['get', '/api/v1/admin/service-groups/1'],
    ['post', '/api/v1/admin/services'],
    ['patch', '/api/v1/admin/branches/1'],
  ];

  it('rejects a visitor with 401 and an EMPLOYEE with 403', async () => {
    const visitor = request.agent(app); // not logged in, but with a valid CSRF token, so CSRF is not what stops it
    const visitorToken = (await visitor.get('/api/v1/csrf')).body.csrfToken;
    for (const [method, path] of routes) {
      const anonymous = await visitor[method](path).set('X-CSRF-Token', visitorToken).send({});
      expect(anonymous.status).toBe(401);
      const res = await employee.agent[method](path)
        .set('X-CSRF-Token', employee.csrfToken)
        .send({});
      expect(res.status).toBe(403);
    }
    expect(mocks.repo.createService).not.toHaveBeenCalled();
  });

  it('has no DELETE route: nothing is ever hard-deleted', async () => {
    const res = await asAdmin('delete', '/api/v1/admin/services/5');
    expect(res.status).toBe(404);
  });
});

describe('creating a service', () => {
  it('turns riyals into halalas, stores a null unit label for FIXED, and writes one audit row', async () => {
    const res = await asAdmin('post', '/api/v1/admin/services').send(newService);
    expect(res.status).toBe(201);
    const [data] = mocks.repo.createService.mock.calls[0];
    expect(data.priceHalalas).toBe(2550);
    expect(data.price).toBeUndefined();
    expect(data.priceUnitLabel).toBeNull();
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit.mock.calls[0][1]).toMatchObject({
      actorId: 1,
      action: 'service.create',
      targetType: 'service',
      targetId: 5,
    });
  });

  it.each(['25.555', '-1', '1e3', '', '0', '0.00', 'abc'])(
    'rejects the price %j',
    async (price) => {
      const res = await asAdmin('post', '/api/v1/admin/services').send({ ...newService, price });
      expect(res.status).toBe(400);
      expect(res.body.error.details.some((d) => d.path === 'price')).toBe(true);
      expect(mocks.repo.createService).not.toHaveBeenCalled();
    },
  );

  it('rejects a form that asks for a password, and says which field', async () => {
    const bad = {
      fields: [{ name: 'secret', label: 'كلمة مرور أبشر', type: 'text', required: true }],
    };
    const res = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      formSchema: bad,
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual(
      expect.objectContaining({
        path: 'formSchema.fields.0.label',
        message: 'credential_field_not_allowed',
      }),
    );
  });

  it('enforces the unit label rule of the database CHECK', async () => {
    const perUnit = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      pricingModel: 'PER_UNIT',
    });
    expect(perUnit.body.error.details).toContainEqual(
      expect.objectContaining({ message: 'unit_label_required' }),
    );
    const fixed = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      priceUnitLabel: 'للنسخة',
    });
    expect(fixed.body.error.details).toContainEqual(
      expect.objectContaining({ message: 'unit_label_not_allowed' }),
    );
    const ok = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      pricingModel: 'PER_UNIT',
      priceUnitLabel: 'للنسخة',
      formSchema: perUnitForm,
    });
    expect(ok.status).toBe(201);
  });

  it('rejects unknown fields, a missing group and an id too large for Postgres', async () => {
    expect(
      (await asAdmin('post', '/api/v1/admin/services').send({ ...newService, active: false }))
        .status,
    ).toBe(400);
    // ADR-067: the document list is bounded text, and never asks for a password or a code (ADR-013).
    for (const requiredDocsAr of [
      'الهوية',
      [''],
      ['س'.repeat(121)],
      Array.from({ length: 16 }, (_, i) => `مستند ${i}`),
      ['صورة الهوية', 'كلمة مرور حسابك'],
      ['رمز التحقق'],
    ]) {
      const create = await asAdmin('post', '/api/v1/admin/services').send({
        ...newService,
        requiredDocsAr,
      });
      expect(create.status).toBe(400);
      const update = await asAdmin('patch', '/api/v1/admin/services/1').send({ requiredDocsAr });
      expect(update.status).toBe(400);
    }
    mocks.repo.findGroup.mockResolvedValue(null);
    const noGroup = await asAdmin('post', '/api/v1/admin/services').send(newService);
    expect(noGroup.status).toBe(400);
    expect(noGroup.body.error.details[0].message).toBe('invalid_group');
    const huge = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      serviceGroupId: 3_000_000_000,
    });
    expect(huge.status).toBe(400);
  });

  it('answers 409 SLUG_TAKEN when the slug exists', async () => {
    mocks.repo.createService.mockRejectedValue(Object.assign(new Error('x'), { code: 'P2002' }));
    const res = await asAdmin('post', '/api/v1/admin/services').send(newService);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLUG_TAKEN');
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('updating', () => {
  it('writes only a deactivate row when only `active` changes', async () => {
    const res = await asAdmin('patch', '/api/v1/admin/services/5').send({ active: false });
    expect(res.status).toBe(200);
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit.mock.calls[0][1].action).toBe('service.deactivate');
  });

  it('writes an update row, and an activate row when both change', async () => {
    mocks.repo.findService.mockResolvedValue({ id: 5, active: false });
    await asAdmin('patch', '/api/v1/admin/services/5').send({ nameAr: 'اسم جديد', active: true });
    expect(mocks.recordAudit.mock.calls.map((c) => c[1].action)).toEqual([
      'service.update',
      'service.activate',
    ]);
  });

  it('needs model and price together, never accepts a slug, and needs at least one field', async () => {
    expect((await asAdmin('patch', '/api/v1/admin/services/5').send({ price: '10' })).status).toBe(
      400,
    );
    expect(
      (await asAdmin('patch', '/api/v1/admin/services/5').send({ slug: 'new-slug' })).status,
    ).toBe(400);
    expect((await asAdmin('patch', '/api/v1/admin/services/5').send({})).status).toBe(400);
    const ok = await asAdmin('patch', '/api/v1/admin/services/5').send({
      pricingModel: 'MONTHLY',
      price: '99',
      priceUnitLabel: 'شهرياً',
    });
    expect(ok.status).toBe(200);
    expect(mocks.repo.updateService.mock.calls[0][1]).toMatchObject({
      priceHalalas: 9900,
      priceUnitLabel: 'شهرياً',
    });
  });

  it('answers 404 for an unknown id and 400 for an id Postgres cannot hold (never 500)', async () => {
    mocks.repo.findService.mockResolvedValue(null);
    expect(
      (await asAdmin('patch', '/api/v1/admin/services/99').send({ active: false })).status,
    ).toBe(404);
    expect((await asAdmin('get', '/api/v1/admin/services/99999999999')).status).toBe(400);
    expect((await asAdmin('get', '/api/v1/admin/services/0x10')).status).toBe(400);
  });
});

describe('groups and categories', () => {
  it('refuses a group in a category that does not exist', async () => {
    mocks.repo.findCategory.mockResolvedValue(null);
    const res = await asAdmin('post', '/api/v1/admin/service-groups').send({
      categoryId: 9,
      slug: 'new-group',
      nameAr: 'مجموعة',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].message).toBe('invalid_category');
  });

  it('refuses an upper-case or spaced slug', async () => {
    for (const slug of ['New Group', 'NEW', '-x', 'x-', 'a--b']) {
      const res = await asAdmin('post', '/api/v1/admin/categories').send({ slug, nameAr: 'تصنيف' });
      expect(res.status).toBe(400);
    }
  });
});

// ADR-061: the server is the source of truth for hours; the admin form only helps.
describe('branch hours are validated by the server', () => {
  const branch = { slug: 'hours', nameAr: 'فرع', addressAr: 'العنوان' };
  const send = (weeklyHours) =>
    asAdmin('post', '/api/v1/admin/branches').send({ ...branch, weeklyHours });

  it('refuses a closing time before the opening time, with the field path', async () => {
    const res = await send({ ...WEEK_9_TO_5, thu: [{ open: '22:00', close: '02:00' }] });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'weeklyHours.thu.0.close', message: 'close_before_open' }),
    );
    expect(mocks.repo.createBranch).not.toHaveBeenCalled();
  });

  it('refuses the old free text, a missing day and a 12-hour string', async () => {
    const { fri: _fri, ...noFriday } = WEEK_9_TO_5;
    for (const weeklyHours of [
      '9-5',
      noFriday,
      { ...WEEK_9_TO_5, sat: [{ open: '9:00 AM', close: '17:00' }] },
    ]) {
      expect((await send(weeklyHours)).status).toBe(400);
    }
    const legacy = await asAdmin('post', '/api/v1/admin/branches').send({
      ...branch,
      workingHours: '9-5',
    });
    expect(legacy.status).toBe(400);
    expect(mocks.repo.createBranch).not.toHaveBeenCalled();
  });
});

describe('switching a branch off', () => {
  it('is refused while active employees work there', async () => {
    mocks.repo.countActiveEmployees.mockResolvedValue(2);
    const res = await asAdmin('patch', '/api/v1/admin/branches/3').send({ active: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BRANCH_HAS_ACTIVE_EMPLOYEES');
    expect(mocks.repo.updateBranch).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('is refused while paid tickets are unfinished', async () => {
    mocks.repo.countUnfinishedTickets.mockResolvedValue(1);
    const res = await asAdmin('patch', '/api/v1/admin/branches/3').send({ active: false });
    expect(res.body.error.code).toBe('BRANCH_HAS_OPEN_TICKETS');
  });

  it('takes the row lock first, and works when the branch is empty', async () => {
    const res = await asAdmin('patch', '/api/v1/admin/branches/3').send({ active: false });
    expect(res.status).toBe(200);
    expect(mocks.repo.lockBranch).toHaveBeenCalledWith(3, {});
    expect(mocks.recordAudit.mock.calls[0][1].action).toBe('branch.deactivate');
  });

  it('does not run the checks when a branch is switched ON or only renamed', async () => {
    mocks.repo.findBranch.mockResolvedValue({ id: 3, active: false });
    await asAdmin('patch', '/api/v1/admin/branches/3').send({ active: true });
    await asAdmin('patch', '/api/v1/admin/branches/3').send({ nameAr: 'اسم جديد' });
    expect(mocks.repo.lockBranch).not.toHaveBeenCalled();
  });
});

describe('unknown body fields are rejected on every table (.strict())', () => {
  const create = {
    categories: { slug: 'x-cat', nameAr: 'تصنيف' },
    'service-groups': { categoryId: 1, slug: 'x-group', nameAr: 'مجموعة' },
    services: newService,
    branches: { slug: 'x-branch', nameAr: 'فرع', addressAr: 'العنوان', weeklyHours: WEEK_9_TO_5 },
  };

  it.each(Object.keys(create))(
    '%s: `active`, `id` and unknown keys are refused on create',
    async (path) => {
      for (const name of ['createCategory', 'createGroup', 'createBranch']) {
        mocks.repo[name].mockResolvedValue({ id: 1 });
      }
      for (const extra of [{ active: false }, { id: 99 }, { isAdmin: true }]) {
        const res = await asAdmin('post', `/api/v1/admin/${path}`).send({
          ...create[path],
          ...extra,
        });
        expect(res.status).toBe(400);
      }
      expect((await asAdmin('post', `/api/v1/admin/${path}`).send(create[path])).status).toBe(201);
    },
  );

  it.each(Object.keys(create))('%s: `slug` and `id` are refused on update', async (path) => {
    mocks.repo.findCategory.mockResolvedValue({ id: 1, active: true });
    mocks.repo.findGroup.mockResolvedValue({ id: 1, active: true });
    for (const extra of [{ slug: 'new-slug' }, { id: 99 }, { createdAt: '2020-01-01' }]) {
      const res = await asAdmin('patch', `/api/v1/admin/${path}/1`).send({
        nameAr: 'اسم',
        ...extra,
      });
      expect(res.status).toBe(400);
    }
  });

  it('refuses a group that tries to change category', async () => {
    const res = await asAdmin('patch', '/api/v1/admin/service-groups/1').send({ categoryId: 2 });
    expect(res.status).toBe(400);
  });
});

describe('the audit row', () => {
  it('has actor, action, target type and target id only, and shares the transaction of the change', async () => {
    mocks.repo.createBranch.mockResolvedValue({ id: 7 });
    const res = await asAdmin('post', '/api/v1/admin/branches').send({
      slug: 'b7',
      nameAr: 'فرع',
      addressAr: 'العنوان',
      weeklyHours: WEEK_9_TO_5,
    });
    expect(res.status).toBe(201);
    const [tx, entry] = mocks.recordAudit.mock.calls[0];
    expect(Object.keys(entry).sort()).toEqual(['action', 'actorId', 'targetId', 'targetType']);
    expect(entry).toEqual({
      actorId: 1,
      action: 'branch.create',
      targetType: 'branch',
      targetId: 7,
    });
    // the same `tx` object reached the repository write and the audit write: one transaction
    expect(mocks.repo.createBranch.mock.calls[0][1]).toBe(tx);
  });

  it('is not written when the change itself fails', async () => {
    mocks.repo.createBranch.mockRejectedValue(new Error('boom'));
    await asAdmin('post', '/api/v1/admin/branches').send({
      slug: 'b8',
      nameAr: 'فرع',
      addressAr: 'العنوان',
      weeklyHours: WEEK_9_TO_5,
    });
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('error bodies do not leak internals', () => {
  const body = { slug: 'leaky', nameAr: 'فرع', addressAr: 'العنوان', weeklyHours: WEEK_9_TO_5 };

  it('hides a database error behind a generic 500', async () => {
    const dbError = Object.assign(
      new Error('Invalid `prisma.branch.create()` invocation: SELECT "id" FROM "branches" WHERE x'),
      { code: 'P2010', meta: { query: 'SELECT secret FROM employees' } },
    );
    mocks.repo.createBranch.mockRejectedValue(dbError);
    const res = await asAdmin('post', '/api/v1/admin/branches').send(body);
    expect(res.status).toBe(500);
    expect(Object.keys(res.body)).toEqual(['error']);
    expect(Object.keys(res.body.error).sort()).toEqual(['code', 'message', 'requestId']);
    const text = JSON.stringify(res.body);
    for (const secret of [
      'prisma',
      'SELECT',
      'invocation',
      'P2010',
      'secret',
      'node_modules',
      '.js:',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('answers a duplicate slug with a fixed code and no database details', async () => {
    mocks.repo.createBranch.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed on the fields: (`slug`)'), {
        code: 'P2002',
        meta: { target: ['slug'], modelName: 'Branch' },
      }),
    );
    const res = await asAdmin('post', '/api/v1/admin/branches').send(body);
    expect(res.status).toBe(409);
    const text = JSON.stringify(res.body);
    for (const secret of ['Unique constraint', 'meta', 'modelName', 'P2002']) {
      expect(text).not.toContain(secret);
    }
  });

  it('validation errors name the field and the rule, never the value that was sent', async () => {
    const res = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      price: 'TOP-SECRET-VALUE',
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('TOP-SECRET-VALUE');
  });
});

describe('services: quantity, price and form rules (ADR-024)', () => {
  const storedPerUnit = {
    id: 5,
    active: true,
    pricingModel: 'PER_UNIT',
    priceHalalas: 300,
    formSchema: perUnitForm,
  };
  const note = { name: 'notes', label: 'ملاحظات', type: 'text', required: false, maxLength: 300 };
  const patchService = (body) => asAdmin('patch', '/api/v1/admin/services/5').send(body);
  const messages = (res) => res.body.error.details.map((d) => `${d.path}:${d.message}`);

  it('create: PER_UNIT without a quantity field is a 400 that names the problem', async () => {
    const res = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      pricingModel: 'PER_UNIT',
      priceUnitLabel: 'للنسخة',
    });
    expect(res.status).toBe(400);
    expect(messages(res)).toEqual(['formSchema:quantity_field_required']);
    expect(mocks.repo.createService).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('create: FIXED may not use the reserved name quantity', async () => {
    const res = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      formSchema: perUnitForm,
    });
    expect(res.status).toBe(400);
    expect(messages(res)).toEqual(['formSchema.fields.0.name:quantity_field_not_allowed']);
  });

  it('create: price x maximum quantity must fit the integer total', async () => {
    const res = await asAdmin('post', '/api/v1/admin/services').send({
      ...newService,
      pricingModel: 'PER_UNIT',
      priceUnitLabel: 'للنسخة',
      price: '999999.99',
      formSchema: perUnitForm,
    });
    expect(res.status).toBe(400);
    expect(messages(res)).toEqual(['formSchema.fields.0.max:total_exceeds_limit']);
  });

  it('update: locks the service row before reading it, then writes', async () => {
    mocks.repo.findService.mockResolvedValue(storedPerUnit);
    const order = [];
    mocks.repo.lockService.mockImplementation(async () => order.push('lock'));
    mocks.repo.findService.mockImplementation(async () => {
      order.push('find');
      return storedPerUnit;
    });
    mocks.repo.updateService.mockImplementation(async () => {
      order.push('update');
      return { id: 5 };
    });
    expect((await patchService({ nameAr: 'اسم جديد' })).status).toBe(200);
    expect(order).toEqual(['lock', 'find', 'update']);
    expect(mocks.repo.lockService).toHaveBeenCalledWith(5, {});
  });

  it('update: switching to PER_UNIT without a quantity field is refused, using the STORED form', async () => {
    mocks.repo.findService.mockResolvedValue({
      ...storedPerUnit,
      pricingModel: 'FIXED',
      formSchema: { fields: [note] },
    });
    const res = await patchService({
      pricingModel: 'PER_UNIT',
      price: '3',
      priceUnitLabel: 'للنسخة',
    });
    expect(res.status).toBe(400);
    expect(messages(res)).toEqual(['formSchema:quantity_field_required']);
    expect(mocks.repo.updateService).not.toHaveBeenCalled();
  });

  it('update: switching away from PER_UNIT while the form keeps quantity is refused', async () => {
    mocks.repo.findService.mockResolvedValue(storedPerUnit);
    const res = await patchService({ pricingModel: 'FIXED', price: '3' });
    expect(res.status).toBe(400);
    expect(messages(res)).toEqual(['formSchema.fields.0.name:quantity_field_not_allowed']);
    // the same request with the field removed is accepted
    const ok = await patchService({
      pricingModel: 'FIXED',
      price: '3',
      formSchema: { fields: [note] },
    });
    expect(ok.status).toBe(200);
  });

  it('update: a field may not change type, but may be removed, added or relabelled', async () => {
    mocks.repo.findService.mockResolvedValue({
      ...storedPerUnit,
      formSchema: { fields: [perUnitForm.fields[0], { ...note, name: 'fk3x9a2' }] },
    });
    const changed = await patchService({
      formSchema: {
        fields: [
          perUnitForm.fields[0],
          { name: 'fk3x9a2', label: 'تاريخ', type: 'date', required: false },
        ],
      },
    });
    expect(changed.status).toBe(400);
    expect(messages(changed)).toEqual(['formSchema.fields.1.type:field_type_changed']);

    const removed = await patchService({ formSchema: { fields: [perUnitForm.fields[0]] } });
    expect(removed.status).toBe(200);
    const relabelled = await patchService({
      formSchema: { fields: [{ ...perUnitForm.fields[0], label: 'عدد الصفحات' }] },
    });
    expect(relabelled.status).toBe(200);
  });

  it('update: a request that touches neither model, price nor form is not blocked on an old row', async () => {
    mocks.repo.findService.mockResolvedValue({ ...storedPerUnit, formSchema: { fields: [note] } });
    expect((await patchService({ active: false })).status).toBe(200);
    expect((await patchService({ nameAr: 'اسم جديد', sortOrder: 4 })).status).toBe(200);
  });
});
