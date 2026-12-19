import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import { requireIdempotencyKey } from '../booking/booking.schemas.js';
import { createServiceBody } from '../catalog-admin/catalog-admin.schemas.js';
import * as controller from './service-requests.controller.js';
import {
  ADMIN_ACT_LIMIT,
  ADMIN_READ_LIMIT,
  SUBMIT_LIMIT_PER_IP,
  SUBMIT_WINDOW_MS,
} from './service-requests.policy.js';
import {
  adminListQuery,
  emptyBody,
  rejectBody,
  requestIdParams,
  submitBody,
} from './service-requests.schemas.js';

// Public, mounted at /api/v1 (ADR-066). CSRF and the global limit already ran in app.js. Order: the per-IP limit
// counts first, then the cheap header check, then the body (as POST /bookings).
export function serviceRequestsRouter(useRedis = !config.isTest) {
  const router = Router();
  router.post(
    '/service-requests',
    createLimiter(
      { name: 'service-request-submit', windowMs: SUBMIT_WINDOW_MS, limit: SUBMIT_LIMIT_PER_IP },
      useRedis,
    ),
    requireIdempotencyKey,
    validate({ body: submitBody }),
    controller.submit,
  );
  return router;
}

const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/admin behind the admin gate in app.js; its own guards as the second layer (as every admin router).
export function serviceRequestsAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);
  const read = limiterFor('admin-service-requests-read', ADMIN_READ_LIMIT, useRedis);
  const act = limiterFor('admin-service-requests-act', ADMIN_ACT_LIMIT, useRedis);
  const params = validate({ params: requestIdParams });
  const noBody = validate({ params: requestIdParams, body: emptyBody });

  router.get('/service-requests', read, validate({ query: adminListQuery }), controller.adminList);
  router.get('/service-requests/:requestId', read, params, controller.adminDetail);
  router.post('/service-requests/:requestId/review', act, noBody, controller.startReview);
  router.post(
    '/service-requests/:requestId/reject',
    act,
    validate({ params: requestIdParams, body: rejectBody }),
    controller.reject,
  );
  router.post(
    '/service-requests/:requestId/create-service',
    act,
    validate({ params: requestIdParams, body: createServiceBody }),
    controller.createService,
  );
  router.post('/service-requests/:requestId/notified', act, noBody, controller.markNotified);
  return router;
}
