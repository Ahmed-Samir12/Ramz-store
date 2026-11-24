import { Router } from 'express';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireStaff } from './auth.middleware.js';
import * as authController from './auth.controller.js';
import { changePasswordBody, loginBody } from './auth.schemas.js';
import { loginThrottle } from './login-throttle.js';

// useRedis is false only in tests: the counters then live in memory (see app.js).
export function staffRouter(useRedis) {
  const router = Router();

  router.post(
    '/staff/login',
    validate({ body: loginBody }),
    loginThrottle(useRedis),
    authController.login,
  );
  router.post('/staff/logout', authController.logout);
  router.get('/staff/me', requireStaff, authController.me);

  // NOT behind requirePasswordChanged: this is the one thing a temporary-password account must be able to do.
  // The "current password" check makes it a password-guessing oracle for someone holding a hijacked session,
  // so it gets its own, stricter limit (per IP; offices share an IP, so the number is generous).
  router.post(
    '/staff/change-password',
    requireStaff,
    createLimiter({ name: 'staff-password-change', windowMs: 15 * 60 * 1000, limit: 20 }, useRedis),
    validate({ body: changePasswordBody }),
    authController.changePassword,
  );

  return router;
}
