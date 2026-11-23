import { Router } from 'express';
import { validate } from '../../shared/middleware/validate.js';
import { requireStaff } from './auth.middleware.js';
import * as authController from './auth.controller.js';
import { loginBody } from './auth.schemas.js';
import { loginThrottle } from './login-throttle.js';

// useRedis is false only in tests: the login counters then live in memory (see app.js).
export function staffRouter(useRedis) {
  const router = Router();

  // Order matters: validate (cleans the email) -> throttle (counts the attempt) -> controller.
  // The CSRF check already ran for every POST in app.js, before the router is reached.
  router.post(
    '/staff/login',
    validate({ body: loginBody }),
    loginThrottle(useRedis),
    authController.login,
  );
  router.post('/staff/logout', authController.logout);
  router.get('/staff/me', requireStaff, authController.me);

  return router;
}
