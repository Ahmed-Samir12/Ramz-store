// Counters for login throttling (ADR-020). Two stores with the same behaviour:
//   createRedisStore  - production: shared by every app instance, survives restarts.
//   createMemoryStore - tests only (like the memory session store and memory rate limiter).
//
// A store has two operations:
//   reserve(keys, limits, windowMs)  atomically: if ANY counter already reached its limit, answer
//                                    "blocked" and change nothing; otherwise add 1 to ALL counters.
//   release(resetKeys, refundKeys)   after a successful login: delete `resetKeys`, and give back the
//                                    one attempt that was reserved in each of `refundKeys`.
//
// Why reserve BEFORE checking the password: the check and the count are one atomic step, so 100
// parallel requests cannot all slip under the limit. At most `limit` passwords are ever checked.
// Why the window is FIXED (the time-to-live is set when the counter is created and never extended):
// an attacker cannot keep a victim locked out by hammering, and nothing is ever locked permanently.
// Why a blocked request changes nothing: otherwise an attacker who is already blocked could keep
// pushing the victim's account counter up.

// Lua runs inside Redis as one uninterrupted step. KEYS = counters, ARGV[1] = window in ms,
// ARGV[2..] = the limit of each counter. Returns { 1, 0 } (allowed) or { 0, retryAfterMs }.
const RESERVE_SCRIPT = `
local window = tonumber(ARGV[1])
local blocked = false
local retryAfter = 1
for i = 1, #KEYS do
  local count = tonumber(redis.call('GET', KEYS[i]) or '0')
  if count >= tonumber(ARGV[i + 1]) then
    blocked = true
    local ttl = redis.call('PTTL', KEYS[i])
    if ttl < 0 then ttl = window end
    if ttl > retryAfter then retryAfter = ttl end
  end
end
if blocked then return { 0, retryAfter } end
for i = 1, #KEYS do
  local count = redis.call('INCR', KEYS[i])
  if count == 1 or redis.call('PTTL', KEYS[i]) < 0 then redis.call('PEXPIRE', KEYS[i], window) end
end
return { 1, 0 }
`;

// KEYS[1] is deleted. KEYS[2..] each lose one attempt (the key is deleted when it reaches zero).
const RELEASE_SCRIPT = `
redis.call('DEL', KEYS[1])
for i = 2, #KEYS do
  local count = tonumber(redis.call('GET', KEYS[i]) or '0')
  if count > 1 then redis.call('DECR', KEYS[i]) elseif count == 1 then redis.call('DEL', KEYS[i]) end
end
return 1
`;

// `sendCommand` takes an array like ['EVAL', ...] and returns the Redis reply (the same style as
// the rate limiter in shared/middleware/rate-limit.js).
export function createRedisStore(sendCommand) {
  return {
    async reserve(keys, limits, windowMs) {
      const reply = await sendCommand([
        'EVAL',
        RESERVE_SCRIPT,
        String(keys.length),
        ...keys,
        String(windowMs),
        ...limits.map(String),
      ]);
      const allowed = Number(reply[0]) === 1;
      return { allowed, retryAfterMs: allowed ? 0 : Number(reply[1]) };
    },

    async release(resetKey, refundKeys) {
      await sendCommand([
        'EVAL',
        RELEASE_SCRIPT,
        String(1 + refundKeys.length),
        resetKey,
        ...refundKeys,
      ]);
    },
  };
}

// Same rules in memory. JavaScript runs one step at a time, so each method is atomic by itself.
export function createMemoryStore(now = () => Date.now()) {
  const counters = new Map(); // key -> { count, expiresAt }

  function read(key) {
    const entry = counters.get(key);
    if (entry && entry.expiresAt <= now()) {
      counters.delete(key);
      return undefined;
    }
    return entry;
  }

  return {
    async reserve(keys, limits, windowMs) {
      let retryAfterMs = 0;
      keys.forEach((key, index) => {
        const entry = read(key);
        if (entry && entry.count >= limits[index]) {
          retryAfterMs = Math.max(retryAfterMs, entry.expiresAt - now(), 1);
        }
      });
      if (retryAfterMs > 0) return { allowed: false, retryAfterMs };

      for (const key of keys) {
        const entry = read(key);
        if (entry) entry.count += 1;
        else counters.set(key, { count: 1, expiresAt: now() + windowMs });
      }
      return { allowed: true, retryAfterMs: 0 };
    },

    async release(resetKey, refundKeys) {
      counters.delete(resetKey);
      for (const key of refundKeys) {
        const entry = read(key);
        if (!entry) continue;
        if (entry.count > 1) entry.count -= 1;
        else counters.delete(key);
      }
    },
  };
}
