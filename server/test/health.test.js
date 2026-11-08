import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/database/prisma.js';
import { redis } from '../src/database/redis.js';
import { checkReadiness } from '../src/modules/health/health.service.js';
import { useFakeClock } from './helpers/fake-clock.js';

// The database and Redis are replaced by fakes, so these tests need no Docker.
vi.mock('../src/database/prisma.js', () => ({ prisma: { $queryRaw: vi.fn() } }));
vi.mock('../src/database/redis.js', () => ({ redis: { ping: vi.fn() } }));

const app = createApp();

beforeEach(() => {
  prisma.$queryRaw.mockReset().mockResolvedValue([{}]);
  redis.ping.mockReset().mockResolvedValue('PONG');
});

describe('health endpoints', () => {
  it('/livez answers without touching the database', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('down'));
    const res = await request(app).get('/livez');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('/healthz is 200 when Postgres and Redis answer', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });

  it('/healthz is 503 when the database is down, and does not leak the reason', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('password authentication failed for user x'));
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'degraded', checks: { database: 'down', redis: 'up' } });
    expect(JSON.stringify(res.body)).not.toContain('password');
  });

  it('/healthz is 503 when Redis gives a wrong answer', async () => {
    redis.ping.mockResolvedValue('nope');
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(503);
    expect(res.body.checks.redis).toBe('down');
  });
});

describe('health check timeout', () => {
  let clock;
  afterEach(() => clock?.restore());

  it('reports "down" when the database does not answer in 2 seconds', async () => {
    clock = useFakeClock();
    prisma.$queryRaw.mockReturnValue(new Promise(() => {})); // never answers
    const pending = checkReadiness();
    await clock.advance(2_001);
    await expect(pending).resolves.toEqual({
      ok: false,
      checks: { database: 'down', redis: 'up' },
    });
  });
});
