import { Router } from 'express';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './catalog.admin.controller.js';
import * as schemas from './catalog.admin.schemas.js';

// Mounted at /api/admin in app.js. The guards run for EVERY route below, in this order:
//   1. requireStaff            who are you?        (401)
//   2. requirePasswordChanged  real password, not a temporary one?   (403 PASSWORD_CHANGE_REQUIRED)
//   3. requireAdmin            are you an admin?   (403)
// The guards are repeated here on purpose (the employees router has them too): this router stays safe
// even if someone changes the order of `app.use` lines. The cost is one extra staff lookup per request.
// CSRF was already checked for every POST/PATCH in app.js.
export const catalogAdminRouter = Router();
catalogAdminRouter.use(requireStaff, requirePasswordChanged, requireAdmin);

// list, read, create, update: the same four routes for each table. There is no DELETE route.
function crudRoutes(path, handlers, { create, update }) {
  const params = validate({ params: schemas.idParams });
  catalogAdminRouter.get(`/${path}`, handlers.list);
  catalogAdminRouter.get(`/${path}/:id`, params, handlers.get);
  catalogAdminRouter.post(`/${path}`, validate({ body: create }), handlers.create);
  catalogAdminRouter.patch(
    `/${path}/:id`,
    validate({ params: schemas.idParams, body: update }),
    handlers.update,
  );
}

crudRoutes('categories', controller.categories, {
  create: schemas.createCategoryBody,
  update: schemas.updateCategoryBody,
});
crudRoutes('service-groups', controller.groups, {
  create: schemas.createGroupBody,
  update: schemas.updateGroupBody,
});
crudRoutes('services', controller.services, {
  create: schemas.createServiceBody,
  update: schemas.updateServiceBody,
});
crudRoutes('branches', controller.branches, {
  create: schemas.createBranchBody,
  update: schemas.updateBranchBody,
});
