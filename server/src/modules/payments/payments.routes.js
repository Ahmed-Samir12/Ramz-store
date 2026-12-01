import express, { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import * as controller from './payments.controller.js';
import { gatewayIdBody, startBody, statusBody, webhookBody } from './payments.schemas.js';

// Customer endpoints, mounted at /api/v1 (after rate limit, session and CSRF). The return page polls status every
// 5 seconds for up to 2 minutes, so the limit is generous.
export function paymentsRouter(useRedis = !config.isTest) {
  const router = Router();
  const limiter = createLimiter(
    { name: 'payments', windowMs: 15 * 60 * 1000, limit: 120 },
    useRedis,
  );

  router.post('/payments/start', limiter, validate({ body: startBody }), controller.start);
  router.post(
    '/payments/gateway-id',
    limiter,
    validate({ body: gatewayIdBody }),
    controller.recordGatewayId,
  );
  router.post('/payments/status', limiter, validate({ body: statusBody }), controller.status);
  return router;
}

// Server-to-server. Mounted in app.js BEFORE the global 20 KB JSON parser, session and CSRF: it has its own body
// limit and proves itself with the shared token plus a re-fetch from Moyasar.
export function webhookRouter(useRedis = !config.isTest) {
  const router = Router();
  router.post(
    '/webhooks/moyasar',
    createLimiter({ name: 'webhook', windowMs: 15 * 60 * 1000, limit: 300 }, useRedis),
    express.json({ limit: '64kb' }),
    validate({ body: webhookBody }),
    controller.moyasarWebhook,
  );
  return router;
}
