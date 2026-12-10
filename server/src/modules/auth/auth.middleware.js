// Guards for routes that only logged-in staff may use. (Role checks are task T1.5.)
//   router.get('/x', requireStaff, controller)   ->  req.staff = { id, fullName, role, branchId, ... }
import { ForbiddenError, UnauthorizedError } from '../../shared/errors.js';
import * as authService from './auth.service.js';
import { destroySession, isIdleExpired, isSessionFresh, recordActivity } from './staff-session.js';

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
  // Already checked earlier in THIS request (the /api/v1/admin gate, then the router's own guard). req.staff is set
  // only below, after every check passed, so trusting it within the same request is safe and saves a query.
  if (req.staff) return next();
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

  // A password change or reset kills every session that was created before it.
  const changedAt = staff.passwordChangedAt?.getTime();
  if (changedAt && req.session.authenticatedAt < changedAt) {
    await destroySession(req).catch(() => {});
    return next(new UnauthorizedError());
  }

  // Admins only: 30 minutes without activity ends the session (T8.1). Checked after the database read, because the
  // role must come from the database, never from the session.
  if (isIdleExpired(req.session, staff.role)) {
    await destroySession(req).catch(() => {});
    return next(new UnauthorizedError('Session idle', 'SESSION_IDLE'));
  }
  recordActivity(req);

  req.staff = staff;
  next();
}

// A staff member who still has a temporary password may do almost nothing: only change the password,
// read their own profile and log out. Put this AFTER requireStaff on every other staff route.
// It is fail-closed: anything other than an explicit `false` counts as "must change".
export function requirePasswordChanged(req, res, next) {
  if (!req.staff) return next(new UnauthorizedError());
  if (req.staff.mustChangePassword !== false) {
    return next(new ForbiddenError('Password change required', 'PASSWORD_CHANGE_REQUIRED'));
  }
  return next();
}
