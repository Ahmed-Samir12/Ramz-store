import { Router } from 'express';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { noStore } from '../../shared/middleware/security-headers.js';
import { liveness, readiness } from './health.controller.js';

// Mounted before the session and the global limit (monitors must always get an answer), so it needs its own
// protection (T8.1): never cached by a browser or proxy, and a per-IP limit so nobody can use /healthz to hammer
// Postgres and Redis. The limit lives in MEMORY on purpose: a Redis-backed counter would fail exactly when Redis is
// down, which is when the check matters most. 120 a minute is far above any monitor (one every 30 s per location).
export const healthRouter = Router();

healthRouter.use(['/livez', '/healthz'], noStore);
healthRouter.get('/livez', liveness);
healthRouter.get(
  '/healthz',
  createLimiter({ name: 'health', windowMs: 60 * 1000, limit: 120 }, false),
  readiness,
);
