import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import * as controller from './chat.controller.js';
import { RATE_LIMIT } from './chat.policy.js';
import { chatBody } from './chat.schemas.js';

// Public chat assistant (ADR-043), mounted at /api/v1 after the session, the global limit and CSRF (app.js step 5),
// like POST /bookings. Order: the limit counts first, then the body is checked.
export function chatRouter(useRedis = !config.isTest) {
  const router = Router();
  const limiter = createLimiter({ name: 'chat', ...RATE_LIMIT }, useRedis);

  router.post('/chat', limiter, validate({ body: chatBody }), controller.chat);

  return router;
}
