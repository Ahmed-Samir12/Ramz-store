// Login throttling middleware (ADR-020). Runs AFTER validate(), so the email is already cleaned.
//
// Three counters, all with the same fixed window. A login attempt is refused (429) as soon as ANY of
// them is full:
//   1. this IP + this account   (default 5)   stops guessing from one place; cheap to reach
//   2. this account, any IP     (default 15)  stops a spread-out attack on one account
//   3. this IP, any account     (default 30)  stops "password spraying" over many accounts
// Counter 1 is lower than counter 2 on purpose: one attacker is stopped long before they can lock
// the real owner out of the account from everywhere (which is the denial-of-service risk of
// account counters). When the window ends the counters vanish by themselves: no permanent lock.
//
// Counters are keyed by an HMAC of the values, so Redis never holds emails or IP addresses.
// Whether an account exists never changes anything here: unknown emails are counted exactly like
// real ones, so a 429 tells an attacker nothing about accounts.
import { createHmac } from 'node:crypto';
import { ipKeyGenerator } from 'express-rate-limit';
import { config } from '../../config.js';
import { redis } from '../../database/redis.js';
import { TooManyRequestsError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { createMemoryStore, createRedisStore } from './login-throttle.store.js';

function keyFor(kind, value) {
  const digest = createHmac('sha256', config.sessionSecrets[0]) // a rotation resets these counters once (ADR-051)
    .update(`login-throttle:v1:${kind}:${value}`)
    .digest('hex');
  return `rz:login:${kind}:${digest}`;
}

// IPv6 users can pick any address inside their /64 (or larger) range, so IPv6 addresses are
// collapsed to their network before counting. IPv4 is used as it is.
export function throttleKeys(email, ip) {
  const network = ipKeyGenerator(ip || 'unknown');
  return {
    pair: keyFor('pair', `${network}\n${email}`),
    account: keyFor('account', email),
    ip: keyFor('ip', network),
  };
}

// useRedis is false only in tests (like createLimiter).
export function loginThrottle(useRedis = !config.isTest, policy = config.loginThrottle) {
  const store = useRedis
    ? createRedisStore((args) => redis.sendCommand(args))
    : createMemoryStore();
  const limits = [policy.maxPerAccountAndIp, policy.maxPerAccount, policy.maxPerIp];

  return async function throttle(req, res, next) {
    const keys = throttleKeys(req.validated.body.email, req.ip);
    const orderedKeys = [keys.pair, keys.account, keys.ip];

    const result = await store.reserve(orderedKeys, limits, policy.windowMs);
    if (!result.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      logger.warn({ event: 'staff_login_throttled', retryAfterSeconds }, 'staff login throttled');
      return next(new TooManyRequestsError());
    }

    // The controller calls this after a successful login (and the session was created).
    // A failed login simply keeps its reservation: that IS the failure count.
    req.loginAttempt = {
      async succeeded() {
        try {
          await store.release(keys.pair, [keys.account, keys.ip]);
        } catch (err) {
          // The user is already logged in. A counter that could not be refunded only makes the
          // limits slightly stricter until the window ends, so this must not fail the login.
          logger.error({ err }, 'could not release the login throttle counters');
        }
      },
    };
    next();
  };
}
