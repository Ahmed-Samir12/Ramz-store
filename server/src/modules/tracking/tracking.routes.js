import { Router } from 'express';
import { config } from '../../config.js';
import { createLimiter } from '../../shared/middleware/rate-limit.js';
import { validate } from '../../shared/middleware/validate.js';
import * as controller from './tracking.controller.js';
import { MAX_FAILED_PER_CODE, MAX_FAILED_PER_IP, WINDOW_MS } from './tracking.policy.js';
import { trackBody } from './tracking.schemas.js';
import { codeThrottle } from './tracking.throttle.js';

// Public, mounted at /api/v1 in app.js. `policy` is only replaced in tests.
export function trackingRouter(
  useRedis = !config.isTest,
  policy = {
    maxFailedPerIp: MAX_FAILED_PER_IP,
    maxFailedPerCode: MAX_FAILED_PER_CODE,
    windowMs: WINDOW_MS,
  },
) {
  const router = Router();

  // Order: the IP limit first (it also counts badly formed requests), then the body, then the per-code counter.
  router.post(
    '/track',
    createLimiter(
      {
        name: 'track',
        windowMs: policy.windowMs,
        limit: policy.maxFailedPerIp,
        skipSuccessfulRequests: true,
      },
      useRedis,
    ),
    validate({ body: trackBody }),
    codeThrottle(useRedis, policy),
    controller.track,
  );

  return router;
}
