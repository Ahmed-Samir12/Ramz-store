// Health checks only touch the database and Redis.
import { prisma } from '../../database/prisma.js';
import { redis } from '../../database/redis.js';

export async function pingDatabase() {
  await prisma.$queryRaw`SELECT 1`;
}

export async function pingRedis() {
  const reply = await redis.ping();
  if (reply !== 'PONG') throw new Error('unexpected Redis reply');
}
