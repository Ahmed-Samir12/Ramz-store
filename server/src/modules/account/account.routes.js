import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './account.controller.js';
import { confirmEmailBody, updateAccountBody } from './account.schemas.js';

const byStaff = (req) => `staff:${req.staff.id}`;

// Mounted at /api/v1/me in app.js (T7.5, ADR-046). Both roles. A staff member who still has a temporary password must
// change it first (requirePasswordChanged), like every other staff page. The password itself is changed by the
// existing POST /api/v1/staff/change-password, which keeps its own limiter and session policy (ADR-020, ADR-021).
export function accountRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged);

  const read = createLimiter(
    { name: 'account-read', windowMs: 15 * 60 * 1000, limit: 120, keyGenerator: byStaff },
    useRedis,
  );
  // Each email change can run one argon2 check: kept low, per person.
  const update = createLimiter(
    { name: 'account-update', windowMs: 15 * 60 * 1000, limit: 20, keyGenerator: byStaff },
    useRedis,
  );

  // ADR-047: the token is 256 random bits, so guessing is hopeless anyway; the limit only stops a loop.
  const confirm = createLimiter(
    { name: 'account-email-confirm', windowMs: 15 * 60 * 1000, limit: 10, keyGenerator: byStaff },
    useRedis,
  );

  router.get('/', read, controller.getAccount);
  router.patch('/', update, validate({ body: updateAccountBody }), controller.updateAccount);
  router.post(
    '/email/confirm',
    confirm,
    validate({ body: confirmEmailBody }),
    controller.confirmEmail,
  );
  router.delete('/email/pending', update, controller.cancelEmailChange);
  return router;
}
