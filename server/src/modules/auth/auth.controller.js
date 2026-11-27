// HTTP only: read the request, call the service, send the answer.
import { config } from '../../config.js';
import { csrfCookieOptions, generateCsrfToken } from '../../shared/middleware/csrf.js';
import { sessionCookieOptions } from '../../shared/middleware/session.js';
import * as authService from './auth.service.js';
import { destroySession, startStaffSession } from './staff-session.js';

// What the browser may know about a staff member. Never the email or anything about the password.
function publicStaff(staff) {
  return {
    id: staff.id,
    fullName: staff.fullName,
    role: staff.role,
    mustChangePassword: staff.mustChangePassword,
  };
}

// POST /api/v1/staff/login   body: { email, password }
// By the time this runs: the CSRF token was checked (app.js), the body was validated and the attempt
// was counted by the throttle (identity.routes.js).
export async function login(req, res) {
  const { email, password } = req.validated.body;

  const staff = await authService.authenticateStaff({ email, password }); // throws on ANY failure
  await startStaffSession(req, staff.id); // new session id, identity stored and saved
  await req.loginAttempt.succeeded(); // gives the throttle its reservation back

  // The CSRF token is tied to the session id, and the id just changed, so the old token is dead.
  // Forget the old CSRF cookie so a fresh token (and cookie) is made, and hand it to the client now.
  delete req.cookies?.[config.cookies.csrfName];
  res.json({ staff: publicStaff(staff), csrfToken: generateCsrfToken(req, res) });
}

// POST /api/v1/staff/change-password   body: { currentPassword, newPassword }   (behind requireStaff)
// The password change itself also kills every older session (passwordChangedAt). This session gets a
// new id and a new CSRF token, exactly like a login, so this browser stays logged in.
export async function changePassword(req, res) {
  await authService.changeOwnPassword(req.staff.id, req.validated.body);
  await startStaffSession(req, req.staff.id);
  delete req.cookies?.[config.cookies.csrfName];
  res.json({ csrfToken: generateCsrfToken(req, res) });
}

// GET /api/v1/staff/me   (behind requireStaff)
export function me(req, res) {
  res.json({ staff: publicStaff(req.staff) });
}

// POST /api/v1/staff/logout   (CSRF is checked in app.js, like every POST)
// Always safe to call again: with no session it just answers 204.
export async function logout(req, res) {
  if (req.session) await destroySession(req); // if the store fails: 500, not a fake "logged out"

  const { maxAge: _maxAge, ...sessionCookie } = sessionCookieOptions();
  res.clearCookie(config.cookies.sessionName, sessionCookie);
  res.clearCookie(config.cookies.csrfName, csrfCookieOptions);
  res.status(204).end();
}
