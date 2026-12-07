import express, { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireAdmin, requirePasswordChanged, requireStaff } from '../auth/auth.middleware.js';
import * as controller from './notifications.controller.js';
import { emailProblemsQuery, ticketIdParams } from './notifications.schemas.js';

// Resend webhook (T5.5, ADR-041). Mounted in app.js BEFORE express.json, the session and CSRF (CSRF skips /webhooks/):
// the raw bytes are needed for the signature. Own size limit and rate limit, like the Moyasar webhook.
export function resendWebhookRouter(useRedis = !config.isTest) {
  const router = Router();
  router.post(
    '/webhooks/resend',
    createLimiter({ name: 'webhook-resend', windowMs: 15 * 60 * 1000, limit: 300 }, useRedis),
    express.raw({ type: 'application/json', limit: '64kb' }),
    controller.resendWebhook,
  );
  return router;
}

const byStaff = (req) => `staff:${req.staff.id}`;
const limiterFor = (name, limit, useRedis) =>
  createLimiter({ name, windowMs: 15 * 60 * 1000, limit, keyGenerator: byStaff }, useRedis);

// Mounted at /api/v1/admin. Guards once, before any route (the same copy of the guards as the other admin routers,
// ADR-023 decision 5).
export function emailAdminRouter(useRedis = !config.isTest) {
  const router = Router();
  router.use(requireStaff, requirePasswordChanged, requireAdmin);
  router.get(
    '/email-problems',
    limiterFor('email-problems-read', 200, useRedis),
    validate({ query: emailProblemsQuery }),
    controller.emailProblems,
  );
  // Reading a customer's address is rarer and audited: a tighter limit.
  router.get(
    '/tickets/:ticketId/email',
    limiterFor('email-reveal', 60, useRedis),
    validate({ params: ticketIdParams }),
    controller.revealEmail,
  );
  return router;
}
