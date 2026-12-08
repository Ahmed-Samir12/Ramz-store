import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { ConflictError, UnauthorizedError, ValidationError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { verifyPassword } from '../../shared/password.js';
import * as repo from './account.repository.js';

// T7.5 personal account (ADR-046). The account is ALWAYS the session's (staffId from req.staff.id): no function here
// takes an id from the request. Editable: fullName (freely) and email (only with the current password). Role, branch,
// active state, capacity and the password are not editable here.

const isUniqueViolation = (err) => err?.code === 'P2002';

function view(account) {
  return {
    id: account.id,
    fullName: account.fullName,
    email: account.email,
    role: account.role,
    active: account.active,
    branch: account.branch ? { id: account.branch.id, nameAr: account.branch.nameAr } : null,
    // Capacity matters only to employees; an admin has no ticket queue.
    maxOpenTickets: account.role === 'EMPLOYEE' ? account.maxOpenTickets : null,
    createdAt: account.createdAt.toISOString(),
  };
}

function fieldError(path, code) {
  return new ValidationError([{ location: 'body', path, code, message: code }]);
}

export async function getAccount(staffId) {
  const account = await repo.findAccount(staffId);
  if (!account?.active) throw new UnauthorizedError(); // requireStaff already checked; a race is still a 401
  return view(account);
}

// Changing the email changes the login identifier, so it needs the current password (a hijacked, unattended session
// cannot take the account over by moving its login). The name needs nothing more than the session.
// The session is kept: neither field is a credential. Only the password change revokes sessions (ADR-021).
export async function updateAccount(staffId, body) {
  const current = await repo.findForReauth(staffId);
  if (!current?.active) throw new UnauthorizedError();

  const data = {};
  const changed = [];
  if (body.fullName !== undefined) {
    data.fullName = body.fullName;
    changed.push('fullName');
  }
  if (body.email !== undefined && body.email !== current.email) {
    if (body.currentPassword === undefined) throw fieldError('currentPassword', 'required');
    if (!(await verifyPassword(current.passwordHash, body.currentPassword))) {
      logger.warn(
        { event: 'account_email_change_failed', employeeId: staffId },
        'wrong current password',
      );
      throw fieldError('currentPassword', 'incorrect');
    }
    data.email = body.email;
    changed.push('email');
  }
  if (changed.length === 0) return getAccount(staffId); // same email, no name: nothing to save

  try {
    return await runInTransaction(async (tx) => {
      const account = await repo.updateAccount(staffId, data, tx);
      // One audit row per changed field (account.update_name, account.update_email). Never the values.
      for (const field of changed) {
        await recordAudit(tx, {
          actorId: staffId,
          action: field === 'email' ? 'account.update_email' : 'account.update_name',
          targetId: staffId,
        });
      }
      return view(account);
    });
  } catch (err) {
    // A logged-in staff member learns that the address is taken: unavoidable with unique logins. Rate limited and
    // audited (ADR-046).
    if (isUniqueViolation(err)) throw new ConflictError('Email already used', 'EMAIL_TAKEN');
    throw err;
  }
}
