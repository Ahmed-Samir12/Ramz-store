// The one Prisma client of the app. Repositories import `prisma` from here.
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from '../config.js';
import { PrismaClient } from '../generated/prisma/client.ts';
import { logger } from '../shared/logger.js';

const adapter = new PrismaPg({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
  max: 10,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 15_000, // a stuck query must not hold locks forever
  idle_in_transaction_session_timeout: 30_000,
  application_name: 'ramz-booking',
});

// Only warnings and errors are logged. Query logs would contain customer data.
export const prisma = new PrismaClient({
  adapter,
  log: [
    { emit: 'event', level: 'warn' },
    { emit: 'event', level: 'error' },
  ],
});
prisma.$on('warn', (event) => logger.warn({ target: event.target }, 'prisma warning'));
prisma.$on('error', (event) => logger.error({ target: event.target }, 'prisma error'));

// Runs several queries as one unit: all succeed, or none are saved.
// Use the `tx` that is passed to your function instead of `prisma` inside it.
export function runInTransaction(work, options = {}) {
  return prisma.$transaction(work, { maxWait: 5_000, timeout: 10_000, ...options });
}
