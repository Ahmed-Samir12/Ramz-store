import session from 'express-session';
import { config } from '../../config.js';

export const SESSION_HOURS = 8;

// Cookie sessions. The data lives in the store (Redis); the browser only gets a random id in an
// HttpOnly cookie that JavaScript cannot read. A cookie is only sent once something is saved in the session.
export function sessionMiddleware(store) {
  return session({
    name: config.cookies.sessionName,
    secret: config.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: config.cookies.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_HOURS * 60 * 60 * 1000,
    },
  });
}
