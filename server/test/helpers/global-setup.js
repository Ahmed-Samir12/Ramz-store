import { execSync } from 'node:child_process';

export default function globalSetup() {
  const testUrl = process.env.TEST_DATABASE_URL;

  // Integration tests can be skipped when no test database is configured.
  if (!testUrl) return;

  const databaseName = decodeURIComponent(new URL(testUrl).pathname.replace(/^\/+/, ''));

  if (databaseName !== 'ramz_test') {
    throw new Error('TEST_DATABASE_URL must point to the ramz_test database');
  }

  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testUrl },
  });
}
