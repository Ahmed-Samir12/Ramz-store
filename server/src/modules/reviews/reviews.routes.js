import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import { MAX_FAILED_PER_CODE, WINDOW_MS } from '../tracking/tracking.policy.js';
import { codeThrottle } from '../tracking/tracking.throttle.js';
import * as controller from './reviews.controller.js';
import {
  ADMIN_ACT_LIMIT,
  ADMIN_READ_LIMIT,
  SUBMIT_LIMIT_PER_IP,
  SUBMIT_WINDOW_MS,
} from './reviews.policy.js';
import { adminListQuery, reviewIdParams, submitBody } from './reviews.schemas.js';

// Public, mounted at /api/v1 (ADR-058). The form proves ticket ownership with code + phone, so it shares the tracking
// page's per-code throttle: wrong-phone guesses here and on /track count against the same code.
export function reviewsRouter(useRedis = !config.isTest) {
  const router = Router();
  router.get(
    '/reviews',
    createLimiter({ name: 'reviews-read', windowMs: 60 * 1000, limit: 120 }, useRedis),
    controller.list,
  );
  router.post(
    '/reviews',
    createLimiter(
      { name: 'review-submit', windowMs: SUBMIT_WINDOW_MS, limit: SUBMIT_LIMIT_PER_IP },
      useRedis,
    ),
    validate({ body: submitBody }),
    codeThrottle(useRedis, { maxFailedPerCode: MAX_FAILED_PER_CODE, windowMs: WINDOW_MS }),
    controller.submit,
  );
  return router;
}

const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/admin behind the admin gate in app.js; its own guards as the second layer (as every admin router).
export function reviewsAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);
  const act = limiterFor('admin-reviews-act', ADMIN_ACT_LIMIT, useRedis);
  const params = validate({ params: reviewIdParams });
  router.get(
    '/reviews',
    limiterFor('admin-reviews-read', ADMIN_READ_LIMIT, useRedis),
    validate({ query: adminListQuery }),
    controller.adminList,
  );
  router.post('/reviews/:reviewId/approve', act, params, controller.approve);
  router.post('/reviews/:reviewId/hide', act, params, controller.hide);
  return router;
}
