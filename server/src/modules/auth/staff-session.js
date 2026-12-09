// What a staff login puts in the session, and how it is created and destroyed (ADR-021).
// The session holds ONLY two things: `staffId` and `authenticatedAt`. The role, the branch and
// "is this account still active" are read from the database on every request, so nothing in the
// session (or in the browser) is ever trusted as an authorization source.
import { SESSION_HOURS } from '../../shared/middleware/session.js';

const SESSION_LIFETIME_MS = SESSION_HOURS * 60 * 60 * 1000;

// T8.1: an ADMIN session also ends after 2 hours without the person doing anything. An admin can create accounts,
// reset passwords and refund money, so a forgotten open tab must not stay usable all day. The plan proposed 30
// minutes; the owner chose 2 hours (2026-12-09) because admins check the dashboard a few times a day and the admin
// PC is expected to lock itself (Windows lock screen). Shorten it if admins work on a shared or counter PC. Employees
// keep the 8-hour session: their ticket screen is open all shift on a counter PC.
// "Doing something" = any request the browser does NOT mark as background (header below). The dashboards poll every
// few seconds; counting that would keep an abandoned tab alive forever. The header is set by our client; a request
// without it simply counts as activity, so faking it gains nothing.
export const ADMIN_IDLE_MINUTES = 120;
const ADMIN_IDLE_MS = ADMIN_IDLE_MINUTES * 60 * 1000;
const TOUCH_EVERY_MS = 60 * 1000; // write the session at most once a minute, not on every click
export const BACKGROUND_HEADER = 'x-ramz-background';

// express-session uses callbacks; this turns one into a promise.
function promosifyOperation(operation) {
  return new Promise((resolve, reject) => {
    const callback = (err) => (err ? reject(err) : resolve());
    operation(callback);
  });
}

// Logs the person in: new session id FIRST, identity second, saved to the store before we answer.
//  - regenerate() deletes the old session from the store and creates a new id. That is what stops
//    session fixation: an id the attacker knew before the login is dead after it.
//  - If regenerate fails we throw BEFORE anything is stored: the old session stays anonymous.
//  - If saving fails we throw and remove the half-made session: nobody is left logged in.
export async function startStaffSession(req, staffId) {
  await promosifyOperation((done) => req.session.regenerate(done));
  try {
    req.session.staffId = staffId;
    req.session.authenticatedAt = Date.now();
    req.session.lastActiveAt = req.session.authenticatedAt;
    await promosifyOperation((done) => req.session.save(done));
  } catch (err) {
    await destroySession(req).catch(() => {}); // best effort; the original error is what matters
    throw err;
  }
}

// Removes the session from the store. After this the session id cannot be used again.
export function destroySession(req) {
  return promosifyOperation((done) => req.session.destroy(done));
}

// true while the login is younger than the session lifetime. The cookie already expires after 8
// hours in the browser; this makes the server enforce it too, so a copied cookie cannot outlive it.
export function isSessionFresh(session) {
  return (
    Number.isInteger(session.authenticatedAt) &&
    Date.now() - session.authenticatedAt < SESSION_LIFETIME_MS
  );
}

// true when an admin's session has been idle too long. Sessions from before this rule count from the login.
export function isIdleExpired(session, role, now = Date.now()) {
  if (role !== 'ADMIN') return false;
  const last = Number.isInteger(session.lastActiveAt)
    ? session.lastActiveAt
    : session.authenticatedAt;
  return now - last > ADMIN_IDLE_MS;
}

// Records activity for a request the person made (not a background poll).
export function recordActivity(req, now = Date.now()) {
  if (req.get(BACKGROUND_HEADER) === '1') return;
  const last = req.session.lastActiveAt;
  if (!Number.isInteger(last) || now - last >= TOUCH_EVERY_MS) req.session.lastActiveAt = now;
}
