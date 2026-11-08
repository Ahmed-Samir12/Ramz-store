import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, runInTransaction } from '../../src/database/prisma.js';
import { redis } from '../../src/database/redis.js';

// Integration tests use the real Postgres and Redis (docker compose up -d).
// They only run when these are set, so `npm test` works without Docker:
//   TEST_DATABASE_URL=postgres://ramz:ramz_dev_password@127.0.0.1:5432/ramz_test
//   TEST_REDIS_URL=redis://127.0.0.1:6379
describe.skipIf(!process.env.TEST_DATABASE_URL)('Postgres with Prisma', () => {
  beforeAll(async () => {
    await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS m0_probe (id integer PRIMARY KEY)`;
    await prisma.$executeRaw`DELETE FROM m0_probe`;
  });
  afterAll(async () => {
    await prisma.$executeRaw`DROP TABLE IF EXISTS m0_probe`;
    await prisma.$disconnect();
  });

  it('answers a simple query', async () => {
    const rows = await prisma.$queryRaw`SELECT 1 AS ok`;
    expect(rows[0].ok).toBe(1);
  });

  it('saves a transaction that succeeds', async () => {
    await runInTransaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO m0_probe (id) VALUES (1)`;
    });
    const rows = await prisma.$queryRaw`SELECT count(*)::int AS n FROM m0_probe WHERE id = 1`;
    expect(rows[0].n).toBe(1);
  });

  it('undoes a transaction that throws', async () => {
    await expect(
      runInTransaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO m0_probe (id) VALUES (2)`;
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    const rows = await prisma.$queryRaw`SELECT count(*)::int AS n FROM m0_probe WHERE id = 2`;
    expect(rows[0].n).toBe(0);
  });
});

describe.skipIf(!process.env.TEST_REDIS_URL)('Redis', () => {
  beforeAll(() => redis.connect());
  afterAll(() => redis.close());

  it('answers PING', async () => {
    expect(await redis.ping()).toBe('PONG');
  });
});
