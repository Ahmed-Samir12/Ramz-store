import { getDummyHash, isArgon2idHash, verifyPassword } from '../../shared/password.js';
import { InvalidCredentialsError } from '../../shared/errors.js';
import * as authRepository from './auth.repository.js';
import { logger } from '../../shared/logger.js';

export async function authenticateStaff({ email, password }) {
  const employee = await authRepository.findStaffForLogin(email);

  const hasUsableHash = employee !== null && isArgon2idHash(employee.passwordHash);
  const hash = hasUsableHash ? employee.passwordHash : await getDummyHash();
  const passwordMatches = await verifyPassword(hash, password);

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
// Called on every protected request, so deactivation takes effect immediately.
export async function getActiveStaff(id) {
  const employee = await authRepository.findStaffForSession(id);
  return employee && employee.active ? employee : null;
}
