import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import {
  InvalidCredentialsError,
  UnauthorizedError,
  ValidationError,
} from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import {
  getDummyHash,
  hashPassword,
  isArgon2idHash,
  verifyPassword,
} from '../../shared/password.js';
import * as authRepository from './auth.repository.js';

export async function authenticateStaff({ email, password }) {
  const employee = await authRepository.findStaffForLogin(email);

  const hasUsableHash = employee !== null && isArgon2idHash(employee.passwordHash);
  const hash = hasUsableHash ? employee.passwordHash : await getDummyHash();
  const passwordMatches = await verifyPassword(hash, password); // ALWAYS runs, so every failure takes the same time

  let reason = null;
  if (!employee) reason = 'unknown_account';
  else if (!hasUsableHash) reason = 'unusable_hash';
  else if (!employee.active) reason = 'inactive_account';
  else if (!passwordMatches) reason = 'wrong_password';

  if (reason) {
    const level = reason === 'unusable_hash' ? 'error' : 'warn';
    logger[level](
      { event: 'staff_login_failed', reason, employeeId: employee?.id },
      'staff login failed',
    );
    throw new InvalidCredentialsError();
  }

  return {
    id: employee.id,
    fullName: employee.fullName,
    role: employee.role,
    mustChangePassword: employee.mustChangePassword,
  };
}

// The staff member for a logged-in session, or null if the account is gone or deactivated.
export async function getActiveStaff(id) {
  const employee = await authRepository.findStaffForSession(id);
  return employee?.active ? employee : null;
}

// A wrong value in a field is a 400 the form can show next to that field (error.details[].path).
function fieldError(path, code) {
  return new ValidationError([{ location: 'body', path, code, message: code }]);
}

// "Change my password". Used for the forced change on first login and any later change.
export async function changeOwnPassword(staffId, { currentPassword, newPassword }) {
  const employee = await authRepository.findStaffForPasswordChange(staffId);
  if (!employee?.active) throw new UnauthorizedError();

  if (!(await verifyPassword(employee.passwordHash, currentPassword))) {
    logger.warn(
      { event: 'staff_password_change_failed', employeeId: staffId },
      'wrong current password',
    );
    throw fieldError('currentPassword', 'incorrect');
  }
  // Without this check the temporary password could simply be typed again and nothing would change.
  if (await verifyPassword(employee.passwordHash, newPassword)) {
    throw fieldError('newPassword', 'same_as_current');
  }

  const passwordHash = await hashPassword(newPassword); // slow, so done before the transaction starts
  await runInTransaction(async (tx) => {
    await authRepository.updateOwnPassword(staffId, passwordHash, tx);
    await recordAudit(tx, {
      actorId: staffId,
      action: 'staff.change_password',
      targetId: staffId,
    });
  });
}
