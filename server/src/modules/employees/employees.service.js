// Admin employee management (T1.6). Business rules live here; the controller only handles HTTP.
// Every change and its audit row are written in ONE transaction: both are saved or neither is.
import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.js';
import { generateTemporaryPassword, hashPassword } from '../../shared/password.js';
import * as repo from './employees.repository.js';

// Prisma's "unique constraint failed" code. Our only unique field on employees is the email.
const isUniqueViolation = (err) => err?.code === 'P2002';

// The shape sent to the browser: the open-ticket count is a plain number, not Prisma's `_count`.
function toPublic({ _count, ...employee }) {
  return { ...employee, openTickets: _count?.tickets ?? 0 };
}

// Finds the employee an admin wants to change. Admin accounts are NOT managed through this API:
// they are created and recovered from the command line (ADR-022). That also means an admin can never
// deactivate themselves or the last admin, because no admin can be the target of these functions.
async function getManagedEmployee(id, db) {
  const employee = await repo.findEmployeeById(id, db);
  if (!employee) throw new NotFoundError();
  if (employee.role !== 'EMPLOYEE') {
    throw new ForbiddenError(
      'Admin accounts are managed from the command line',
      'ADMIN_ACCOUNT_PROTECTED',
    );
  }
  return toPublic(employee);
}

async function requireActiveBranch(branchId, db) {
  if (!(await repo.findActiveBranch(branchId, db))) {
    throw new ValidationError([
      { location: 'body', path: 'branchId', code: 'invalid_branch', message: 'invalid_branch' },
    ]);
  }
}

function openTicketsConflict() {
  return new ConflictError(
    'The employee has open tickets: reassign them first',
    'EMPLOYEE_HAS_OPEN_TICKETS',
  );
}

export async function listEmployees() {
  return (await repo.listEmployees()).map(toPublic);
}

export async function getEmployee(id) {
  const employee = await repo.findEmployeeById(id);
  if (!employee) throw new NotFoundError();
  return toPublic(employee);
}

// Creates an EMPLOYEE with a random one-time password. The password is returned ONCE, here, and only
// its hash is stored. The employee must replace it at first login (mustChangePassword).
export async function createEmployee(actorId, { fullName, email, branchId, maxOpenTickets }) {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword); // slow, so done before the transaction

  try {
    const employee = await runInTransaction(async (tx) => {
      await requireActiveBranch(branchId, tx);
      const created = await repo.createEmployee(
        {
          fullName,
          email,
          branchId,
          maxOpenTickets,
          passwordHash,
          role: 'EMPLOYEE', // fixed here, never taken from the request
          mustChangePassword: true,
        },
        tx,
      );
      await recordAudit(tx, { actorId, action: 'employee.create', targetId: created.id });
      return created;
    });
    return { employee: toPublic(employee), temporaryPassword };
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError('Email already used', 'EMAIL_TAKEN');
    throw err;
  }
}

// Edits name, email, branch and capacity. Lowering the capacity below the current open tickets is
// allowed: the open tickets stay, the employee simply gets no new ones until under the limit.
// Changing the branch is refused while the employee has open tickets (those tickets belong to the old branch).
export async function updateEmployee(actorId, id, changes) {
  try {
    return await runInTransaction(async (tx) => {
      const current = await getManagedEmployee(id, tx);

      if (changes.branchId !== undefined && changes.branchId !== current.branchId) {
        await requireActiveBranch(changes.branchId, tx);
        if (current.openTickets > 0) throw openTicketsConflict();
      }

      // ADR-047: an admin setting the email ends any change the employee had waiting for its link, so a late
      // confirmation cannot undo the admin's choice.
      const data =
        changes.email !== undefined
          ? {
              ...changes,
              pendingEmail: null,
              emailChangeTokenHash: null,
              emailChangeExpiresAt: null,
            }
          : changes;
      const updated = await repo.updateEmployee(id, data, tx);
      await recordAudit(tx, { actorId, action: 'employee.update', targetId: id });
      return toPublic(updated);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError('Email already used', 'EMAIL_TAKEN');
    throw err;
  }
}

// Deactivates an employee. Order matters: deactivate FIRST (this locks the row until commit, so an
// assignment running at the same moment waits and then sees active = false), THEN count open tickets.
// If there are any, throwing rolls the deactivation back. The employee is locked out at their very next
// request anyway, because requireStaff reads `active` from the database every time.
export async function deactivateEmployee(actorId, id) {
  return runInTransaction(async (tx) => {
    const current = await getManagedEmployee(id, tx);
    if (!current.active) return current; // already inactive: nothing to do, nothing to audit

    await repo.setActive(id, false, tx);
    if ((await repo.countOpenTickets(id, tx)) > 0) throw openTicketsConflict();

    await recordAudit(tx, { actorId, action: 'employee.deactivate', targetId: id });
    return { ...current, active: false };
  });
}

export async function activateEmployee(actorId, id) {
  return runInTransaction(async (tx) => {
    const current = await getManagedEmployee(id, tx);
    if (current.active) return current;

    await repo.setActive(id, true, tx);
    await recordAudit(tx, { actorId, action: 'employee.activate', targetId: id });
    return { ...current, active: true };
  });
}

// For a forgotten password: a new random password, shown once. The employee must change it at next
// login, and every session they had before is invalid immediately.
export async function resetEmployeePassword(actorId, id) {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  await runInTransaction(async (tx) => {
    await getManagedEmployee(id, tx);
    await repo.setTemporaryPassword(id, passwordHash, tx);
    await recordAudit(tx, { actorId, action: 'employee.reset_password', targetId: id });
  });
  return { temporaryPassword };
}
