// End-to-end suite (T8.5, ADR-056): the whole journey in a real browser against a real server and database.
//   npm run e2e            (builds the client, then runs every test here)
// Local only. The server starts on port 3100 with its own database (ramz_e2e, emptied before and after) and its own
// Redis database (index 5), using server/.env for everything else. Payments use the Moyasar TEST key from
// server/.env (sandbox: test card and the 3DS emulator); without a test key the payment tests are skipped.
// Never point this at staging or production: the fixture script empties its database (and refuses other names).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverEnv = parseEnv(readFileSync(path.join(root, 'server/.env'), 'utf8'));
const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;

const databaseUrl = new URL(serverEnv.DATABASE_URL);
databaseUrl.pathname = '/ramz_e2e';
const redisUrl = new URL(serverEnv.REDIS_URL ?? 'redis://127.0.0.1:6379');
redisUrl.pathname = '/5';

export const e2eEnv = {
  DATABASE_URL: databaseUrl.toString(),
  REDIS_URL: redisUrl.toString(),
  BASE_URL,
  PORT: String(PORT),
  LOG_LEVEL: 'warn',
};

export default defineConfig({
  testDir: './tests',
  // One worker, in order: the tests share one employee, one branch and the jobs that run once a minute.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 5 * 60 * 1000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'report' }]],
  outputDir: 'results',
  globalTeardown: './teardown.js',
  use: {
    baseURL: BASE_URL,
    locale: 'ar-SA',
    timezoneId: 'Asia/Riyadh',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    // The fixture JSON (random password) goes to e2e/.state.json, git-ignored and deleted by the teardown.
    command:
      'node --env-file=.env scripts/e2e-fixtures.js setup > ../e2e/.state.json && node --env-file=.env src/server.js',
    cwd: path.join(root, 'server'),
    env: e2eEnv,
    url: `${BASE_URL}/healthz`,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
