import { prisma } from '../../src/database/prisma.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';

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

  // Background assignment runs (heartbeat, payment, sweeper triggers) must finish first: their last
  // transaction can otherwise deadlock with the TRUNCATE below (SQLSTATE 40P01).
  await idle();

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
      "branches",
      "job_runs",
      "alert_state",
      "service_requests"
    RESTART IDENTITY CASCADE
  `;
}
