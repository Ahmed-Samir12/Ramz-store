import express, { Router } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import * as controller from './payments.controller.js';
import { gatewayIdBody, startBody, statusBody, webhookBody } from './payments.schemas.js';

// Branch offices share one IP, so the main limit is per SESSION (the browser that booked). The per-IP limit is only a
// high ceiling. The intent route is stricter: it creates a row and calls Moyasar.
const bySession = (req) => req.session?.id ?? ipKeyGenerator(req.ip);

export function paymentsRouter(useRedis = !config.isTest) {
  const router = Router();
  const ip = createLimiter({ name: 'payments-ip', windowMs: 15 * 60 * 1000, limit: 600 }, useRedis);
  const session = createLimiter(
    { name: 'payments', windowMs: 15 * 60 * 1000, limit: 120, keyGenerator: bySession },
    useRedis,
  );
  const intents = createLimiter(
    { name: 'payment-intent', windowMs: 15 * 60 * 1000, limit: 10, keyGenerator: bySession },
    useRedis,
  );

  router.post('/payments/start', ip, session, validate({ body: startBody }), controller.start);
  router.post('/payments/intent', ip, intents, validate({ body: startBody }), controller.intent);
  router.post(
    '/payments/gateway-id',
    ip,
    session,
    validate({ body: gatewayIdBody }),
    controller.recordGatewayId,
  );
  router.post('/payments/status', ip, session, validate({ body: statusBody }), controller.status);
  return router;
}

// webhookRouter stays exactly as it is.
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
