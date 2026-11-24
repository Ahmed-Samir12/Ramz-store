import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as employees from '../../src/modules/employees/employees.service.js';
import { resetDb } from '../helpers/db.js';

// Runs against the real ramz_test database (needs TEST_DATABASE_URL, like the other integration tests).
// It proves the things the mocked tests cannot: the unique-email error code, the rollback, the open-ticket
// count query, and that the password hash never comes back from the repository.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

async function createFixture() {
  const category = await prisma.category.create({ data: { slug: 'student', nameAr: 'طلاب' } });
  const group = await prisma.serviceGroup.create({
    data: { categoryId: category.id, slug: 'g1', nameAr: 'مجموعة' },
  });
  const service = await prisma.service.create({
    data: {
      serviceGroupId: group.id,
      slug: 's1',
      nameAr: 'خدمة',
      descriptionAr: 'وصف',
      priceHalalas: 10000,
      requiredDocsAr: [],
      formSchema: { fields: [] },
    },
  });
  const branch = await prisma.branch.create({
    data: { nameAr: 'فرع 1', slug: 'b1', addressAr: 'عنوان', workingHours: '09:00 - 17:00' },
  });
  const otherBranch = await prisma.branch.create({
    data: { nameAr: 'فرع 2', slug: 'b2', addressAr: 'عنوان', workingHours: '09:00 - 17:00' },
  });
  const inactiveBranch = await prisma.branch.create({
    data: { nameAr: 'فرع 3', slug: 'b3', addressAr: 'عنوان', workingHours: '-', active: false },
  });
  const admin = await prisma.employee.create({
    data: { email: 'admin@ramz.test', fullName: 'Admin', passwordHash: 'x', role: 'ADMIN' },
  });
  return { service, branch, otherBranch, inactiveBranch, admin };
}

// Your tickets table has CHECK constraints per status (for example IN_PROGRESS needs started_at and
// COMPLETED needs completed_at). This builds a row that is valid for the status it is given.
function ticketTimes(status) {
  const now = new Date();
  const times = {
    paidAt: now,
    dueAt: new Date(now.getTime() + 24 * 3600 * 1000),
    assignedAt: now,
  };
  if (status === 'IN_PROGRESS' || status === 'COMPLETED') times.startedAt = now;
  if (status === 'COMPLETED') times.completedAt = now;
  return times;
}

function openTicket({ service, branch }, employeeId, status = 'ASSIGNED', code = 'RZ-INT0001') {
  return prisma.ticket.create({
    data: {
      publicCode: code,
      serviceId: service.id,
      serviceNameSnapshot: service.nameAr,
      priceHalalas: service.priceHalalas,
      pricingModelSnapshot: service.pricingModel,
      unitPriceHalalas: service.priceHalalas,
      quantity: 1,
      branchId: branch.id,
      customerName: 'Customer',
      customerPhone: '+966500000000',
      customerEmail: 'customer@example.test',
      details: {},
      employeeId,
      status,
      ...ticketTimes(status),
    },
  });
}

integrationDescribe('admin employee management on a real database', () => {
  let fx;
  let input;

  beforeEach(async () => {
    await resetDb();
    fx = await createFixture();
    input = {
      fullName: 'Sara',
      email: 'sara@ramz.test',
      branchId: fx.branch.id,
      maxOpenTickets: 3,
    };
  });

  it('creates an employee: hash stored, hash never returned, audit row written', async () => {
    const { employee, temporaryPassword } = await employees.createEmployee(fx.admin.id, input);

    expect(employee).not.toHaveProperty('passwordHash');
    const row = await prisma.employee.findUnique({ where: { id: employee.id } });
    expect(row.role).toBe('EMPLOYEE');
    expect(row.mustChangePassword).toBe(true);
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row.passwordHash).not.toContain(temporaryPassword);

    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: fx.admin.id,
      action: 'employee.create',
      targetType: 'employee',
      targetId: String(employee.id),
    });
  });

  it('maps a duplicate email to EMAIL_TAKEN (checks Prisma really reports P2002) and writes no audit row', async () => {
    await employees.createEmployee(fx.admin.id, input);
    await expect(employees.createEmployee(fx.admin.id, input)).rejects.toMatchObject({
      status: 409,
      code: 'EMAIL_TAKEN',
    });
    expect(await prisma.auditLog.count()).toBe(1); // only the first creation
  });

  it('rejects an inactive branch', async () => {
    await expect(
      employees.createEmployee(fx.admin.id, { ...input, branchId: fx.inactiveBranch.id }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await prisma.employee.count({ where: { email: 'sara@ramz.test' } })).toBe(0);
  });

  it('counts only ASSIGNED and IN_PROGRESS tickets as open', async () => {
    const { employee } = await employees.createEmployee(fx.admin.id, input);
    await openTicket(fx, employee.id, 'ASSIGNED', 'RZ-INT0001');
    await openTicket(fx, employee.id, 'IN_PROGRESS', 'RZ-INT0002');
    await openTicket(fx, employee.id, 'COMPLETED', 'RZ-INT0003');

    const list = await employees.listEmployees();
    expect(list.find((e) => e.id === employee.id).openTickets).toBe(2);
    expect(JSON.stringify(list)).not.toContain('argon2');
  });

  it('deactivation with an open ticket is rolled back: still active, no audit row', async () => {
    const { employee } = await employees.createEmployee(fx.admin.id, input);
    await openTicket(fx, employee.id);
    const auditBefore = await prisma.auditLog.count();

    await expect(employees.deactivateEmployee(fx.admin.id, employee.id)).rejects.toMatchObject({
      status: 409,
      code: 'EMPLOYEE_HAS_OPEN_TICKETS',
    });

    expect((await prisma.employee.findUnique({ where: { id: employee.id } })).active).toBe(true);
    expect(await prisma.auditLog.count()).toBe(auditBefore);
  });

  it('deactivates and reactivates an employee without open tickets, with audit rows', async () => {
    const { employee } = await employees.createEmployee(fx.admin.id, input);
    await openTicket(fx, employee.id, 'COMPLETED');

    await employees.deactivateEmployee(fx.admin.id, employee.id);
    expect((await prisma.employee.findUnique({ where: { id: employee.id } })).active).toBe(false);
    await employees.activateEmployee(fx.admin.id, employee.id);
    expect((await prisma.employee.findUnique({ where: { id: employee.id } })).active).toBe(true);

    const actions = (await prisma.auditLog.findMany({ orderBy: { id: 'asc' } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(['employee.create', 'employee.deactivate', 'employee.activate']);
  });

  it('refuses a branch change while there are open tickets, allows it afterwards', async () => {
    const { employee } = await employees.createEmployee(fx.admin.id, input);
    const ticket = await openTicket(fx, employee.id);

    await expect(
      employees.updateEmployee(fx.admin.id, employee.id, { branchId: fx.otherBranch.id }),
    ).rejects.toMatchObject({ status: 409, code: 'EMPLOYEE_HAS_OPEN_TICKETS' });

    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { status: 'COMPLETED', ...ticketTimes('COMPLETED') },
    });

    const updated = await employees.updateEmployee(fx.admin.id, employee.id, {
      branchId: fx.otherBranch.id,
    });
    expect(updated.branchId).toBe(fx.otherBranch.id);
  });

  it('refuses to change an admin account', async () => {
    await expect(employees.deactivateEmployee(fx.admin.id, fx.admin.id)).rejects.toMatchObject({
      status: 403,
      code: 'ADMIN_ACCOUNT_PROTECTED',
    });
  });

  it('reset password sets a new hash, forces a change and stamps passwordChangedAt', async () => {
    const { employee } = await employees.createEmployee(fx.admin.id, input);
    await prisma.employee.update({
      where: { id: employee.id },
      data: { mustChangePassword: false },
    });
    const before = await prisma.employee.findUnique({ where: { id: employee.id } });

    await employees.resetEmployeePassword(fx.admin.id, employee.id);

    const after = await prisma.employee.findUnique({ where: { id: employee.id } });
    expect(after.passwordHash).not.toBe(before.passwordHash);
    expect(after.mustChangePassword).toBe(true);
    expect(after.passwordChangedAt).toBeInstanceOf(Date);
  });
});
