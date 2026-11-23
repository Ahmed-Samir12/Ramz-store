import { prisma } from '../../src/database/prisma.js';

function assertTestDatabase() {
  const testUrl = process.env.TEST_DATABASE_URL;

  if (!testUrl) {
    throw new Error('TEST_DATABASE_URL is required before resetting the database');
  }

  if (process.env.DATABASE_URL !== testUrl) {
    throw new Error('Refusing to reset: DATABASE_URL is not TEST_DATABASE_URL');
  }

  const databaseName = decodeURIComponent(new URL(testUrl).pathname.replace(/^\/+/, ''));

  if (databaseName !== 'ramz_test') {
    throw new Error('Refusing to reset a database other than ramz_test');
  }
}

export async function resetDb() {
  assertTestDatabase();

  await prisma.$executeRaw`
    TRUNCATE TABLE
      "tickets",
      "payments",
      "refunds",
      "ticket_events",
      "webhook_events",
      "email_outbox",
      "employees",
      "audit_log",
      "services",
      "categories",
      "branches"
    RESTART IDENTITY CASCADE
  `;
}
