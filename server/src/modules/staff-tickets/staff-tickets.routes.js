import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireEmployee, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './staff-tickets.controller.js';
import { ACT_LIMIT, READ_LIMIT } from './staff-tickets.policy.js';
import { ticketCodeParams } from './staff-tickets.schemas.js';

// Counted per logged-in employee, not per IP: a branch shares one IP. The guards run first, so req.staff exists.
const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/staff/tickets in app.js (ADR-036). Guards once, before any route, so a route added below cannot
// forget them. Employees only: an admin owns no tickets (admin ticket actions are separate routes, T4.8). CSRF was
// already checked for every POST in app.js.
export function staffTicketsRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireEmployee);

  const read = limiterFor('staff-tickets-read', READ_LIMIT, useRedis);
  const act = limiterFor('staff-tickets-act', ACT_LIMIT, useRedis);
  const params = validate({ params: ticketCodeParams });

  router.get('/', read, controller.list);
  router.get('/:code', read, params, controller.get);
  router.post('/:code/start', act, params, controller.start);
  router.post('/:code/complete', act, params, controller.complete);
  router.post('/:code/notified', act, params, controller.notified);
  return router;
}
