import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { redis } from '../../src/database/redis.js';
import { createRedisStore } from '../../src/modules/auth/login-throttle.store.js';

// The Lua scripts of the login throttle on a REAL Redis (ADR-020). The memory store proves the rules;
// only Redis can prove that they hold when many requests arrive at the same moment.
// The database layer is replaced (no Postgres needed); sessions and counters are real Redis.
const mocks = vi.hoisted(() => ({
  auth: { findStaffForLogin: vi.fn(), findStaffForSession: vi.fn() },
}));
vi.mock('../../src/database/prisma.js', () => ({
  prisma: {},
  runInTransaction: (work) => work({}),
}));
vi.mock('../../src/modules/auth/auth.repository.js', () => mocks.auth);

const { createApp } = await import('../../src/app.js');
const { hashPassword } = await import('../../src/shared/password.js');

const WINDOW = 15 * 60 * 1000;
const run = process.env.TEST_REDIS_URL ? describe : describe.skip;

const command = (args) => redis.sendCommand(args);
const store = createRedisStore(command);
const get = async (key) => Number((await command(['GET', key])) ?? 0);
const pttl = async (key) => Number(await command(['PTTL', key]));

// Each test uses its own keys, so tests cannot disturb each other.
function newKeys() {
  const id = randomUUID();
  return [
    `rz:test:throttle:${id}:pair`,
    `rz:test:throttle:${id}:account`,
    `rz:test:throttle:${id}:ip`,
  ];
}

async function deleteKeys(pattern) {
  const found = await redis.keys(pattern);
  if (found.length > 0) await redis.del(found);
}

run('login throttle on real Redis', () => {
  beforeAll(async () => {
    await redis.connect();
  });

  afterEach(async () => {
    await deleteKeys('rz:test:throttle:*');
  });

  afterAll(async () => {
    await deleteKeys('rz:test:throttle:*');
    await deleteKeys('rz:login:*');
    await deleteKeys('rz:sess:*');
    await deleteKeys('rz:rl:global:*');
    await redis.close();
  });

  describe('reserve', () => {
    it('20 parallel attempts with a limit of 5 let exactly 5 through', async () => {
      const keys = newKeys();

      const results = await Promise.all(
        Array.from({ length: 20 }, () => store.reserve(keys, [5, 15, 30], WINDOW)),
      );

      expect(results.filter((r) => r.allowed)).toHaveLength(5);
      expect(await get(keys[0])).toBe(5);
    });

    it('100 parallel attempts over three counters still let exactly the smallest limit through', async () => {
      const keys = newKeys();

      const results = await Promise.all(
        Array.from({ length: 100 }, () => store.reserve(keys, [5, 15, 30], WINDOW)),
      );

      expect(results.filter((r) => r.allowed)).toHaveLength(5);
      // All three counters moved together: nothing was counted for a blocked request.
      expect(await get(keys[0])).toBe(5);
      expect(await get(keys[1])).toBe(5);
      expect(await get(keys[2])).toBe(5);
    });

    it('a blocked request changes no counter at all', async () => {
      const keys = newKeys();
      for (let i = 0; i < 5; i += 1) await store.reserve(keys, [5, 15, 30], WINDOW);

      for (let i = 0; i < 30; i += 1) {
        expect((await store.reserve(keys, [5, 15, 30], WINDOW)).allowed).toBe(false);
      }

      expect(await get(keys[0])).toBe(5);
      expect(await get(keys[1])).toBe(5);
      expect(await get(keys[2])).toBe(5);
    });

    it('gives a retry time that is positive and never longer than the window', async () => {
      const keys = newKeys();
      for (let i = 0; i < 5; i += 1) await store.reserve(keys, [5, 15, 30], WINDOW);

      const blocked = await store.reserve(keys, [5, 15, 30], WINDOW);

      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterMs).toBeGreaterThan(0);
      expect(blocked.retryAfterMs).toBeLessThanOrEqual(WINDOW);
    });

    it('every counter has an expiry, so no lock can be permanent', async () => {
      const keys = newKeys();
      await store.reserve(keys, [5, 15, 30], WINDOW);

      for (const key of keys) {
        const ttl = await pttl(key);
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(WINDOW);
      }
    });

    it('the window is fixed: more attempts and blocked attempts never push the expiry later', async () => {
      const keys = newKeys();
      await store.reserve(keys, [3, 15, 30], WINDOW);
      const firstTtl = await pttl(keys[0]);

      await new Promise((resolve) => setTimeout(resolve, 50));
      await store.reserve(keys, [3, 15, 30], WINDOW);
      await store.reserve(keys, [3, 15, 30], WINDOW);
      await store.reserve(keys, [3, 15, 30], WINDOW); // blocked

      expect(await pttl(keys[0])).toBeLessThanOrEqual(firstTtl - 40);
    });

    it('a counter vanishes when its window ends', async () => {
      const keys = newKeys();
      for (let i = 0; i < 2; i += 1) await store.reserve(keys, [2, 15, 30], 300);
      expect((await store.reserve(keys, [2, 15, 30], 300)).allowed).toBe(false);

      await new Promise((resolve) => setTimeout(resolve, 400));

      expect((await store.reserve(keys, [2, 15, 30], 300)).allowed).toBe(true);
    });
  });

  describe('release', () => {
    it('deletes the pair counter and refunds one attempt on the others', async () => {
      const keys = newKeys();
      for (let i = 0; i < 3; i += 1) await store.reserve(keys, [5, 15, 30], WINDOW);

      await store.release(keys[0], [keys[1], keys[2]]);

      expect(await command(['EXISTS', keys[0]])).toBe(0);
      expect(await get(keys[1])).toBe(2);
      expect(await get(keys[2])).toBe(2);
    });

    it('deletes a refunded counter that reaches zero, and never goes below zero', async () => {
      const keys = newKeys();
      await store.reserve(keys, [5, 15, 30], WINDOW);

      await store.release(keys[0], [keys[1], keys[2]]);
      await store.release(keys[0], [keys[1], keys[2]]); // again: nothing left to give back

      for (const key of keys) expect(await command(['EXISTS', key])).toBe(0);
    });

    it('20 parallel releases of one login never make a counter negative', async () => {
      const keys = newKeys();
      for (let i = 0; i < 5; i += 1) await store.reserve(keys, [5, 15, 30], WINDOW);

      await Promise.all(
        Array.from({ length: 20 }, () => store.release(keys[0], [keys[1], keys[2]])),
      );

      expect(await get(keys[1])).toBe(0);
      expect(await get(keys[2])).toBe(0);
    });
  });

  describe('through the real app (Redis sessions and Redis counters)', () => {
    const PASSWORD = 'correct horse battery staple';
    const email = `throttle-${randomUUID()}@ramz.test`; // unique, so reruns do not collide

    it('blocks the 6th attempt with 429, and Redis holds no email or IP address', async () => {
      const passwordHash = await hashPassword(PASSWORD);
      mocks.auth.findStaffForLogin.mockImplementation(async (value) =>
        value === email
          ? {
              id: 1,
              fullName: 'Staff',
              role: 'ADMIN',
              active: true,
              mustChangePassword: false,
              passwordHash,
            }
          : null,
      );
      const app = createApp({ useRedis: true });
      const agent = request.agent(app);
      const { body } = await agent.get('/api/v1/csrf');
      const attempt = (password) =>
        agent
          .post('/api/v1/staff/login')
          .set('X-CSRF-Token', body.csrfToken)
          .send({ email, password });

      for (let i = 0; i < 5; i += 1) expect((await attempt('wrong password')).status).toBe(401);
      const blocked = await attempt(PASSWORD);

      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

      const keys = await redis.keys('rz:login:*');
      expect(keys.length).toBeGreaterThanOrEqual(3);
      for (const key of keys) {
        expect(key).not.toContain(email);
        expect(key).not.toContain('127.0.0.1');
        expect(await pttl(key)).toBeGreaterThan(0);
      }
    });
  });
});
