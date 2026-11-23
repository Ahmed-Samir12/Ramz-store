// What a staff login puts in the session, and how it is created and destroyed (ADR-021).
// The session holds ONLY two things: `staffId` and `authenticatedAt`. The role, the branch and
// "is this account still active" are read from the database on every request, so nothing in the
// session (or in the browser) is ever trusted as an authorization source.
import { SESSION_HOURS } from '../../shared/middleware/session.js';

const SESSION_LIFETIME_MS = SESSION_HOURS * 60 * 60 * 1000;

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
