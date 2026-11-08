# ADR-016: `redis` (node-redis) as the application Redis client

- **Status:** Accepted, 2026-10-30. Decided while implementing M0.
- **Context:** `connect-redis` v10 (session store) only supports node-redis v5+, not ioredis. `rate-limit-redis` works with either.
- **Decision:** One node-redis client, created in `src/database/redis.js`, serves sessions and rate limiting. Background jobs (BullMQ, M4 and M5) will create their own connections from `REDIS_URL`, so the two libraries never share a client.
- **Pros:** one client for the web process; sessions and limits verified against a real Redis in integration tests.
- **Cons:** two Redis client libraries will exist once BullMQ is added.
- **What can go wrong:** library upgrades that change the session store's expectations. Mitigation: the Redis integration tests run in CI.
