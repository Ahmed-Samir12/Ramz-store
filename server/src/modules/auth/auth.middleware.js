// Guards for routes that only logged-in staff may use. (Role checks are task T1.5.)
//   router.get('/x', requireStaff, controller)   ->  req.staff = { id, fullName, role, branchId, ... }
import { ForbiddenError, UnauthorizedError } from '../../shared/errors.js';
import * as authService from './auth.service.js';
import { destroySession, isSessionFresh } from './staff-session.js';

const STAFF_ROLES = new Set(['EMPLOYEE', 'ADMIN']);

// Role authorization is deliberately separate from authentication. Mount after requireStaff so
// the role comes from the active employee record loaded from the database on this request.
export function requireRole(...roles) {
  if (roles.length === 0 || roles.some((role) => !STAFF_ROLES.has(role))) {
    throw new TypeError('requireRole needs one or more supported staff roles');
  }

  return function authorizeRole(req, res, next) {
    if (!req.staff) return next(new UnauthorizedError());
    if (!STAFF_ROLES.has(req.staff.role) || !roles.includes(req.staff.role)) {
      return next(new ForbiddenError());
    }
    return next();
  };
}

export const requireEmployee = requireRole('EMPLOYEE');
export const requireAdmin = requireRole('ADMIN');

// The session only says "this is employee N, logged in at time T". Everything else is checked
// against the database on every request: the account must still exist and still be active.
// A deactivated employee is therefore locked out on their very next request.
export async function requireStaff(req, res, next) {
  const { staffId } = req.session ?? {};
  if (!Number.isInteger(staffId)) return next(new UnauthorizedError());

  if (!isSessionFresh(req.session)) {
    await destroySession(req).catch(() => {});
    return next(new UnauthorizedError());
  }

  const staff = await authService.getActiveStaff(staffId);
  if (!staff) {
    await destroySession(req).catch(() => {});
    return next(new UnauthorizedError());
  }

  req.staff = staff;
  next();
}

export function requirePasswordChanged(req, res, next) {
  if (req.staff.mustChangePassword) {
    return next(new ForbiddenError('Password change required', 'PASSWORD_CHANGE_REQUIRED'));
  }

  next();
}
