import session from 'express-session';
import { config } from '../../config.js';

export const SESSION_HOURS = 8;

// The attributes of the session cookie. Logout must clear the cookie with the SAME path, secure,
// sameSite and httpOnly values, or the browser keeps the old cookie. Both use this one function.
export function sessionCookieOptions(cfg = config) {
  return {
    httpOnly: true,
    secure: cfg.cookies.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_HOURS * 60 * 60 * 1000,
  };
}

// Cookie sessions. The data lives in the store (Redis); the browser only gets a random id in an
// HttpOnly cookie that JavaScript cannot read. A cookie is only sent once something is saved in the session.
export function sessionMiddleware(store) {
  return session({
    name: config.cookies.sessionName,
    secret: config.sessionSecrets, // first signs, all verify (ADR-051)
    store,
    resave: false,
    saveUninitialized: false,
    cookie: sessionCookieOptions(),
  });
}
