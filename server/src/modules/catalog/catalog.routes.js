import { Router } from 'express';
import { z } from 'zod';
import { slugParam } from '../../shared/schemas.js';
import { validate } from '../../shared/middleware/validate.js';
import * as controller from './catalog.controller.js';

// Public routes, mounted at /api in app.js. No login, GET only.
export const catalogRouter = Router();

const bySlug = validate({ params: z.object({ slug: slugParam }) });

catalogRouter.get('/catalog', controller.catalog);
catalogRouter.get('/categories/:slug', bySlug, controller.category);
catalogRouter.get('/services/:slug', bySlug, controller.service);
