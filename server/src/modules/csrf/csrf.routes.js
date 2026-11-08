import { Router } from 'express';
import { getCsrfToken } from './csrf.controller.js';

export const csrfRouter = Router();

csrfRouter.get('/csrf', getCsrfToken);
