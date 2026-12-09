import { doubleCsrf } from 'csrf-csrf';
import { config } from '../../config.js';

// Webhooks come from other servers (the payment gateway) and cannot send a CSRF token.
// They check themselves in another way (task T3.3). Keep this list very short.
const skipPrefixes = ['/webhooks/'];

// Exported so logout can clear the CSRF cookie with the same attributes.
export const csrfCookieOptions = {
  sameSite: 'strict',
  secure: config.cookies.secure,
  httpOnly: true,
  path: '/',
};

// CSRF protection: every POST, PUT, PATCH and DELETE must send the token from GET /api/v1/csrf
// in the X-CSRF-Token header. The token is tied to the user's session.
const csrf = doubleCsrf({
  getSecret: () => config.csrfSecrets, // first signs, all verify (ADR-051)
  getSessionIdentifier: (req) => req.session.id,
  cookieName: config.cookies.csrfName,
  cookieOptions: csrfCookieOptions,
  size: 32,
  getCsrfTokenFromRequest: (req) => req.headers['x-csrf-token'], // header only (ADR-021): no body fallback
  skipCsrfProtection: (req) => skipPrefixes.some((prefix) => req.path.startsWith(prefix)),
  errorConfig: { statusCode: 403, message: 'invalid csrf token', code: 'EBADCSRFTOKEN' },
});

export const csrfProtection = csrf.doubleCsrfProtection;
export const generateCsrfToken = csrf.generateCsrfToken;
