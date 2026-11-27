import { Router } from 'express';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './employees.controller.js';
import { createEmployeeBody, employeeIdParams, updateEmployeeBody } from './employees.schemas.js';

// Mounted at /api/v1/admin in app.js. The guards run for EVERY route below, in this order:
//   1. requireStaff            who are you?        (401)
//   2. requirePasswordChanged  is it a real password, not a temporary one?   (403 PASSWORD_CHANGE_REQUIRED)
//   3. requireAdmin            are you an admin?   (403)
// CSRF was already checked for every POST/PATCH in app.js.
export const employeesAdminRouter = Router();
employeesAdminRouter.use(requireStaff, requirePasswordChanged, requireAdmin);

const params = validate({ params: employeeIdParams });

employeesAdminRouter.get('/employees', controller.list);
employeesAdminRouter.get('/employees/:id', params, controller.get);
employeesAdminRouter.post('/employees', validate({ body: createEmployeeBody }), controller.create);
employeesAdminRouter.patch(
  '/employees/:id',
  validate({ params: employeeIdParams, body: updateEmployeeBody }),
  controller.update,
);
employeesAdminRouter.post('/employees/:id/deactivate', params, controller.deactivate);
employeesAdminRouter.post('/employees/:id/activate', params, controller.activate);
employeesAdminRouter.post('/employees/:id/reset-password', params, controller.resetPassword);
