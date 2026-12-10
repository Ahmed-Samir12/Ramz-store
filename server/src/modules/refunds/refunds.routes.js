import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './refunds.controller.js';
import { closeRefundBody, refundIdParams, ticketIdParams } from './refunds.schemas.js';

// Counted per logged-in admin, not per IP. The guards run first, so req.staff exists.
const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/admin in app.js (ADR-035). Guards once, before any route. This is the fourth admin router with
// its own copy of the guards (ADR-023 decision 5 asked to consolidate at the third): not done here, to keep this
// change about refunds.
export function refundsAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);

  router.get('/refunds', limiterFor('refund-queue', 200, useRedis), controller.queue);

  // Money actions: few and deliberate.
  const act = limiterFor('refund-queue-act', 60, useRedis);
  router.post(
    '/refunds/:refundId/retry',
    act,
    validate({ params: refundIdParams }),
    controller.retry,
  );
  // ADR-059: the money went back outside the system; the worker will never be asked again.
  router.post(
    '/refunds/:refundId/close',
    act,
    validate({ params: refundIdParams, body: closeRefundBody }),
    controller.close,
  );
  router.post(
    '/tickets/:ticketId/queue-refund',
    act,
    validate({ params: ticketIdParams }),
    controller.queueRefund,
  );
  return router;
}
