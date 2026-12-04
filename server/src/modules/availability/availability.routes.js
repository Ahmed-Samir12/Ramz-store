import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import {
  requireAdmin,
  requireEmployee,
  requirePasswordChanged,
  requireStaff,
} from '../auth/auth.middleware.js';
import * as controller from './availability.controller.js';
import { setPresenceBody } from './availability.schemas.js';

// Counted per logged-in person, not per IP: a branch shares one IP. The guards run first, so req.staff exists.
const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/staff in app.js, AFTER staffRouter (login, logout, me, change-password are answered there).
// Guards once, before any route: a route added below cannot forget them. Employees only: an admin has no branch.
export function presenceRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireEmployee);

  const limiter = limiterFor('presence', 100, useRedis); // a heartbeat is 15 per 15 minutes
  router.post('/heartbeat', limiter, controller.heartbeat);
  router.post('/presence', limiter, validate({ body: setPresenceBody }), controller.setPresence);
  return router;
}

// Mounted at /api/v1/admin. This is the THIRD admin router with its own copy of the guards (ADR-023 decision 5
// said: at the third one, move the guards to one admin router in app.js). See ADR-032.
export function availabilityAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);

  // The admin page polls every 15 seconds: 60 requests per 15 minutes per open tab.
  router.get('/availability', limiterFor('availability-board', 200, useRedis), controller.board);
  return router;
}
