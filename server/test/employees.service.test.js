import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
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
  tx: { marker: 'tx' },
}));

vi.mock('../src/database/prisma.js', () => ({
  prisma: {},
  runInTransaction: (work) => work(mocks.tx),
}));
vi.mock('../src/modules/employees/employees.repository.js', () => mocks.repo);
vi.mock('../src/shared/audit.js', () => ({ recordAudit: mocks.recordAudit }));

const service = await import('../src/modules/employees/employees.service.js');
const { verifyPassword } = await import('../src/shared/password.js');

const ADMIN_ID = 1;

function employeeRow(overrides = {}) {
  return {
    id: 7,
    fullName: 'Sara',
    email: 'sara@ramz.test',
    role: 'EMPLOYEE',
    active: true,
    branchId: 1,
    maxOpenTickets: 3,
    mustChangePassword: true,
    _count: { tickets: 0 },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.repo.findActiveBranch.mockResolvedValue({ id: 1 });
  mocks.repo.findEmployeeById.mockResolvedValue(employeeRow());
  mocks.repo.countOpenTickets.mockResolvedValue(0);
  // Like the real repository: the `select` returns these fields only, never the passwordHash.
  mocks.repo.createEmployee.mockImplementation(async (data) =>
    employeeRow({ fullName: data.fullName, email: data.email, branchId: data.branchId }),
  );
  mocks.repo.updateEmployee.mockImplementation(async (id, data) => employeeRow({ ...data }));
});

describe('createEmployee', () => {
  const input = { fullName: 'Sara', email: 'sara@ramz.test', branchId: 1, maxOpenTickets: 3 };

  it('creates an EMPLOYEE with a hashed one-time password and an audit row, in one transaction', async () => {
    const { employee, temporaryPassword } = await service.createEmployee(ADMIN_ID, input);

    const saved = mocks.repo.createEmployee.mock.calls[0];
    expect(saved[0].role).toBe('EMPLOYEE');
    expect(saved[0].mustChangePassword).toBe(true);
    expect(saved[0].passwordHash).toMatch(/^\$argon2id\$/);
    expect(saved[0].passwordHash).not.toContain(temporaryPassword);
    expect(await verifyPassword(saved[0].passwordHash, temporaryPassword)).toBe(true);
    expect(saved[1]).toBe(mocks.tx); // used the transaction, not the plain client

    expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(employee).not.toHaveProperty('passwordHash');
    expect(employee).not.toHaveProperty('_count');
    expect(employee.openTickets).toBe(0);
    expect(mocks.recordAudit).toHaveBeenCalledWith(mocks.tx, {
      actorId: ADMIN_ID,
      action: 'employee.create',
      targetId: 7,
    });
  });

  it('locks the branch before creating an employee', async () => {
    await service.createEmployee(ADMIN_ID, input);

    expect(mocks.repo.findActiveBranch).toHaveBeenCalledWith(input.branchId, mocks.tx);

    expect(mocks.repo.findActiveBranch.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.repo.createEmployee.mock.invocationCallOrder[0],
    );
  });

  it('makes a different password every time', async () => {
    const a = await service.createEmployee(ADMIN_ID, input);
    const b = await service.createEmployee(ADMIN_ID, input);
    expect(a.temporaryPassword).not.toBe(b.temporaryPassword);
  });

  it('rejects an unknown or inactive branch and saves nothing', async () => {
    mocks.repo.findActiveBranch.mockResolvedValue(null);
    await expect(service.createEmployee(ADMIN_ID, input)).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.repo.createEmployee).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('turns a duplicate email into 409 EMAIL_TAKEN', async () => {
    mocks.repo.createEmployee.mockRejectedValue(Object.assign(new Error('x'), { code: 'P2002' }));
    await expect(service.createEmployee(ADMIN_ID, input)).rejects.toMatchObject({
      status: 409,
      code: 'EMAIL_TAKEN',
    });
  });

  it('does not hide other database errors', async () => {
    mocks.repo.createEmployee.mockRejectedValue(new Error('connection lost'));
    await expect(service.createEmployee(ADMIN_ID, input)).rejects.toThrow('connection lost');
  });
});

describe('admin accounts are protected', () => {
  beforeEach(() => {
    mocks.repo.findEmployeeById.mockResolvedValue(employeeRow({ id: 2, role: 'ADMIN' }));
  });

  it.each([
    ['update', () => service.updateEmployee(ADMIN_ID, 2, { fullName: 'X Y' })],
    ['deactivate', () => service.deactivateEmployee(ADMIN_ID, 2)],
    ['activate', () => service.activateEmployee(ADMIN_ID, 2)],
    ['reset password', () => service.resetEmployeePassword(ADMIN_ID, 2)],
  ])('refuses to %s an admin', async (_name, run) => {
    await expect(run()).rejects.toMatchObject({ status: 403, code: 'ADMIN_ACCOUNT_PROTECTED' });
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('answers 404 for an employee that does not exist', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue(null);
    await expect(service.deactivateEmployee(ADMIN_ID, 999)).rejects.toMatchObject({ status: 404 });
  });
});

describe('updateEmployee', () => {
  it('saves the changes and writes an audit row', async () => {
    await service.updateEmployee(ADMIN_ID, 7, { maxOpenTickets: 5 });
    expect(mocks.repo.updateEmployee).toHaveBeenCalledWith(7, { maxOpenTickets: 5 }, mocks.tx);
    expect(mocks.recordAudit).toHaveBeenCalledWith(mocks.tx, {
      actorId: ADMIN_ID,
      action: 'employee.update',
      targetId: 7,
    });
  });

  it('refuses a branch change while the employee has open tickets', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue(employeeRow({ _count: { tickets: 2 } }));
    await expect(service.updateEmployee(ADMIN_ID, 7, { branchId: 2 })).rejects.toMatchObject({
      status: 409,
      code: 'EMPLOYEE_HAS_OPEN_TICKETS',
    });
    expect(mocks.repo.updateEmployee).not.toHaveBeenCalled();
  });

  it('allows a branch change when there are no open tickets, but only to an active branch', async () => {
    await service.updateEmployee(ADMIN_ID, 7, { branchId: 2 });
    expect(mocks.repo.findActiveBranch).toHaveBeenCalledWith(2, mocks.tx);
    expect(mocks.repo.updateEmployee).toHaveBeenCalled();

    mocks.repo.findActiveBranch.mockResolvedValue(null);
    await expect(service.updateEmployee(ADMIN_ID, 7, { branchId: 3 })).rejects.toMatchObject({
      status: 400,
    });
  });

  it('allows lowering the capacity below the open tickets', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue(employeeRow({ _count: { tickets: 3 } }));
    await expect(service.updateEmployee(ADMIN_ID, 7, { maxOpenTickets: 1 })).resolves.toBeTruthy();
  });

  it('turns a duplicate email into 409 EMAIL_TAKEN', async () => {
    mocks.repo.updateEmployee.mockRejectedValue(Object.assign(new Error('x'), { code: 'P2002' }));
    await expect(service.updateEmployee(ADMIN_ID, 7, { email: 'a@b.test' })).rejects.toMatchObject({
      status: 409,
      code: 'EMAIL_TAKEN',
    });
  });
});

describe('deactivateEmployee', () => {
  it('deactivates first, then counts open tickets, then audits', async () => {
    const order = [];
    mocks.repo.setActive.mockImplementation(async () => order.push('setActive'));
    mocks.repo.countOpenTickets.mockImplementation(async () => {
      order.push('count');
      return 0;
    });
    mocks.recordAudit.mockImplementation(async () => order.push('audit'));

    const result = await service.deactivateEmployee(ADMIN_ID, 7);

    expect(order).toEqual(['setActive', 'count', 'audit']);
    expect(mocks.repo.setActive).toHaveBeenCalledWith(7, false, mocks.tx);
    expect(result.active).toBe(false);
  });

  it('refuses when there are open tickets: throws (so the transaction rolls back) and does not audit', async () => {
    mocks.repo.countOpenTickets.mockResolvedValue(2);
    await expect(service.deactivateEmployee(ADMIN_ID, 7)).rejects.toMatchObject({
      status: 409,
      code: 'EMPLOYEE_HAS_OPEN_TICKETS',
    });
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('does nothing for an employee that is already inactive', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue(employeeRow({ active: false }));
    await service.deactivateEmployee(ADMIN_ID, 7);
    expect(mocks.repo.setActive).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('activateEmployee', () => {
  it('activates an inactive employee and audits it', async () => {
    mocks.repo.findEmployeeById.mockResolvedValue(employeeRow({ active: false }));
    const result = await service.activateEmployee(ADMIN_ID, 7);
    expect(mocks.repo.setActive).toHaveBeenCalledWith(7, true, mocks.tx);
    expect(result.active).toBe(true);
    expect(mocks.recordAudit).toHaveBeenCalledWith(mocks.tx, {
      actorId: ADMIN_ID,
      action: 'employee.activate',
      targetId: 7,
    });
  });
});

describe('resetEmployeePassword', () => {
  it('stores only a hash, returns the one-time password and audits it', async () => {
    const { temporaryPassword } = await service.resetEmployeePassword(ADMIN_ID, 7);
    const [id, hash, db] = mocks.repo.setTemporaryPassword.mock.calls[0];
    expect(id).toBe(7);
    expect(db).toBe(mocks.tx);
    expect(await verifyPassword(hash, temporaryPassword)).toBe(true);
    expect(hash).not.toContain(temporaryPassword);
    expect(mocks.recordAudit).toHaveBeenCalledWith(mocks.tx, {
      actorId: ADMIN_ID,
      action: 'employee.reset_password',
      targetId: 7,
    });
  });
});
