import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './admin-tickets.controller.js';
import { ACT_LIMIT, READ_LIMIT } from './admin-tickets.policy.js';
import { notificationReportQuery, reassignBody, ticketIdParams } from './admin-tickets.schemas.js';

// Counted per logged-in admin, not per IP. The guards run first, so req.staff exists.
const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/admin in app.js (ADR-037). Guards once, before any route. The fifth admin router with its own copy
// of the guards (ADR-023 decision 5): consolidating them is a separate change. CSRF was already checked in app.js.
export function ticketsAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);

  const read = limiterFor('admin-tickets-read', READ_LIMIT, useRedis);
  const act = limiterFor('admin-tickets-act', ACT_LIMIT, useRedis);
  const params = validate({ params: ticketIdParams });

  router.get('/tickets', read, controller.list);
  router.get('/tickets/:ticketId/contact', read, params, controller.contact);
  router.get(
    '/reports/notifications',
    read,
    validate({ query: notificationReportQuery }),
    controller.notificationReport,
  );
  router.post('/tickets/:ticketId/notified', act, params, controller.notified);
  router.post(
    '/tickets/:ticketId/reassign',
    act,
    validate({ params: ticketIdParams, body: reassignBody }),
    controller.reassign,
  );
  return router;
}
