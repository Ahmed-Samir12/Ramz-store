import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { config } from '../../config.js';
import { redis } from '../../database/redis.js';
import { TooManyRequestsError } from '../errors.js';

// Limits how many requests one IP address can make in a time window.
//   createLimiter({ name: 'login', windowMs: 15 * 60 * 1000, limit: 10 })
// Counters are kept in Redis so they survive restarts. (Tests use memory instead.)
// Note: all customers in one office share one IP, so keep limits generous.
export function createLimiter(
  { name, windowMs, limit, skipSuccessfulRequests = false, keyGenerator },
  useRedis = !config.isTest,
) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    store: useRedis
      ? new RedisStore({
          prefix: `rz:rl:${name}:`,
          sendCommand: (...args) => redis.sendCommand(args),
        })
      : undefined,
    handler: (req, res, next) => next(new TooManyRequestsError()),
  });
}
