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
import * as controller from './statistics.controller.js';
import { ADMIN_READ_LIMIT, STAFF_READ_LIMIT } from './statistics.policy.js';
import {
  adminEmployeesQuery,
  adminPeriodQuery,
  adminTrendsQuery,
  staffPeriodQuery,
} from './statistics.schemas.js';

// Counted per logged-in person, not per IP. The guards run first, so req.staff exists.
const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/admin in app.js. GET only: statistics never change anything, so there is no CSRF-relevant
// route here. Guards once, before any route (the sixth admin router with its own copy, ADR-023 decision 5).
export function adminStatisticsRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use('/statistics', requireStaff, requirePasswordChanged, requireAdmin);
  const read = limiterFor('admin-statistics', ADMIN_READ_LIMIT, useRedis);

  router.get(
    '/statistics/overview',
    read,
    validate({ query: adminPeriodQuery }),
    controller.adminOverview,
  );
  router.get(
    '/statistics/trends',
    read,
    validate({ query: adminTrendsQuery }),
    controller.adminTrends,
  );
  router.get(
    '/statistics/breakdowns',
    read,
    validate({ query: adminPeriodQuery }),
    controller.adminBreakdowns,
  );
  router.get(
    '/statistics/employees',
    read,
    validate({ query: adminEmployeesQuery }),
    controller.adminEmployees,
  );
  return router;
}

// Mounted at /api/v1/staff/statistics in app.js. Employees only: an admin has no personal ticket statistics.
export function staffStatisticsRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireEmployee);
  const read = limiterFor('staff-statistics', STAFF_READ_LIMIT, useRedis);

  router.get('/overview', read, validate({ query: staffPeriodQuery }), controller.staffOverview);
  router.get('/trends', read, validate({ query: staffPeriodQuery }), controller.staffTrends);
  return router;
}
