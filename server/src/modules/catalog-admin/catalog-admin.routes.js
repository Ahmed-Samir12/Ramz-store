import { Router } from 'express';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './catalog-admin.controller.js';
import * as schemas from './catalog-admin.schemas.js';

// Mounted at /api/v1/admin in app.js. The guards below run ONCE, for every route of this router, in this order:
//   1. requireStaff            who are you?        (401)
//   2. requirePasswordChanged  real password, not a temporary one?   (403 PASSWORD_CHANGE_REQUIRED)
//   3. requireAdmin            are you an admin?   (403)
// Because they are one `router.use` before any route, a route added below cannot forget them.
// CSRF was already checked for every POST/PATCH in app.js. There is no DELETE route: use PATCH { active: false }.
export const catalogAdminRouter = Router();
catalogAdminRouter.use(requireStaff, requirePasswordChanged, requireAdmin);

const byId = validate({ params: schemas.idParams });

// categories
catalogAdminRouter.get('/categories', controller.listCategories);
catalogAdminRouter.get('/categories/:id', byId, controller.getCategory);
catalogAdminRouter.post(
  '/categories',
  validate({ body: schemas.createCategoryBody }),
  controller.createCategory,
);
catalogAdminRouter.patch(
  '/categories/:id',
  validate({ params: schemas.idParams, body: schemas.updateCategoryBody }),
  controller.updateCategory,
);

// service groups
catalogAdminRouter.get('/service-groups', controller.listGroups);
catalogAdminRouter.get('/service-groups/:id', byId, controller.getGroup);
catalogAdminRouter.post(
  '/service-groups',
  validate({ body: schemas.createGroupBody }),
  controller.createGroup,
);
catalogAdminRouter.patch(
  '/service-groups/:id',
  validate({ params: schemas.idParams, body: schemas.updateGroupBody }),
  controller.updateGroup,
);

// services
catalogAdminRouter.get('/services', controller.listServices);
catalogAdminRouter.get('/services/:id', byId, controller.getService);
catalogAdminRouter.post(
  '/services',
  validate({ body: schemas.createServiceBody }),
  controller.createService,
);
catalogAdminRouter.patch(
  '/services/:id',
  validate({ params: schemas.idParams, body: schemas.updateServiceBody }),
  controller.updateService,
);

// branches
catalogAdminRouter.get('/branches', controller.listBranches);
catalogAdminRouter.get('/branches/:id', byId, controller.getBranch);
catalogAdminRouter.post(
  '/branches',
  validate({ body: schemas.createBranchBody }),
  controller.createBranch,
);
catalogAdminRouter.patch(
  '/branches/:id',
  validate({ params: schemas.idParams, body: schemas.updateBranchBody }),
  controller.updateBranch,
);
