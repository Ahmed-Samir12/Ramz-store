// Per-ticket-code throttle for the tracking page (T2.7). Same idea and same store as the staff login throttle
// (ADR-020): the attempt is RESERVED before the lookup, so 100 parallel guesses cannot all slip under the limit, and
// a correct answer gives the counter back.
//   - A blocked request changes nothing, so an attacker who is already blocked cannot push the counter further.
//   - The window is fixed: it never extends, and nothing is locked permanently.
//   - Unknown codes are counted exactly like real ones, so a 429 never tells an attacker which codes exist.
//   - Redis holds an HMAC of the code, never the code itself.
// A correct phone resets the counter (the customer proved they own the ticket). The risk that someone who knows a
// code locks its owner out for 15 minutes is accepted: they would need the code, and the lock ends by itself.
import { createHmac } from 'node:crypto';
import { config } from '../../config.js';
import { redis } from '../../database/redis.js';
import { TooManyRequestsError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { createMemoryStore, createRedisStore } from '../auth/login-throttle.store.js';
import { MAX_FAILED_PER_CODE, WINDOW_MS } from './tracking.policy.js';

function keyFor(publicCode) {
  const digest = createHmac('sha256', config.sessionSecrets[0]) // a rotation resets these counters once (ADR-051)
    .update(`track-throttle:v1:code:${publicCode}`)
    .digest('hex');

  return `rz:track:code:${digest}`;
}

// Runs AFTER validate(), so req.validated.body.publicCode is already clean. useRedis is false only in tests.
export function codeThrottle(
  useRedis = !config.isTest,
  policy = { maxFailedPerCode: MAX_FAILED_PER_CODE, windowMs: WINDOW_MS },
) {
  const store = useRedis
    ? createRedisStore((args) => redis.sendCommand(args))
    : createMemoryStore();

  return async function throttle(req, res, next) {
    const key = keyFor(req.validated.body.publicCode);
    const result = await store.reserve([key], [policy.maxFailedPerCode], policy.windowMs);

    if (!result.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      logger.warn(
        { event: 'ticket_track_throttled', retryAfterSeconds },
        'ticket tracking throttled',
      );
      return next(new TooManyRequestsError());
    }

    // The controller calls this when the phone was right. A failed lookup simply keeps its reservation.
    req.trackAttempt = {
      async succeeded() {
        try {
          await store.release(key, []);
        } catch (err) {
          // The customer already has the answer. A counter that was not reset only makes the limit stricter until
          // the window ends, so this must not fail the request.
          logger.error({ err }, 'could not reset the ticket tracking counter');
        }
      },
    };
    next();
  };
}
