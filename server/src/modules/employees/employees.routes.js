import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './employees.controller.js';
import { createEmployeeBody, employeeIdParams, updateEmployeeBody } from './employees.schemas.js';

// Mounted at /api/v1/admin in app.js. The guards run for EVERY route below, in this order:
//   1. requireStaff            who are you?        (401)
//   2. requirePasswordChanged  is it a real password, not a temporary one?   (403 PASSWORD_CHANGE_REQUIRED)
//   3. requireAdmin            are you an admin?   (403)
// CSRF was already checked for every POST/PATCH in app.js.
export function employeesAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);

  // T8.1: every write here creates an account, changes who can log in, or makes a password. Counted per admin (the
  // guards ran, so req.staff exists): a stolen admin session cannot mint accounts or reset passwords in bulk.
  // 30 writes in 15 minutes is far above real use (a few new staff a month). Reads are not limited here.
  const writes = createLimiter(
    {
      name: 'admin-employees',
      windowMs: 15 * 60 * 1000,
      limit: 30,
      keyGenerator: (req) => `staff:${req.staff.id}`,
    },
    useRedis,
  );
  const params = validate({ params: employeeIdParams });

  router.get('/employees', controller.list);
  router.get('/employees/:id', params, controller.get);
  router.post('/employees', writes, validate({ body: createEmployeeBody }), controller.create);
  router.patch(
    '/employees/:id',
    writes,
    validate({ params: employeeIdParams, body: updateEmployeeBody }),
    controller.update,
  );
  router.post('/employees/:id/deactivate', writes, params, controller.deactivate);
  router.post('/employees/:id/activate', writes, params, controller.activate);
  router.post('/employees/:id/reset-password', writes, params, controller.resetPassword);
  return router;
}
