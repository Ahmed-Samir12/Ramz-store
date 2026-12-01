// Runs before every test file: gives the app valid settings so it can start.
const defaults = {
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgres://test:test@127.0.0.1:5432/test',
  REDIS_URL: 'redis://127.0.0.1:6379',
  SESSION_SECRET: 'test-session-secret-test-session-secret-0000',
  CSRF_SECRET: 'test-csrf-secret-test-csrf-secret-1111111',
  MOYASAR_PUBLISHABLE_KEY: 'pk_test_testPublishableKey000',
  MOYASAR_SECRET_KEY: 'sk_test_testSecretKey000',
  MOYASAR_WEBHOOK_SECRET: 'test-webhook-secret-test-webhook-secret-00',
};
// Vitest sets BASE_URL=/ on its own (a Vite default), so this one must be forced.
process.env.BASE_URL = 'http://localhost:5173';

// Tests must give the same result whether or not the client was built, so by default the app
// finds no client build. Tests that need one pass `clientDistDir` to createApp().
process.env.CLIENT_DIST_DIR = '/nonexistent-client-build';

for (const [name, value] of Object.entries(defaults)) {
  process.env[name] ??= value;
}

// Integration tests point the app at the test database and Redis.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
if (process.env.TEST_REDIS_URL) process.env.REDIS_URL = process.env.TEST_REDIS_URL;
