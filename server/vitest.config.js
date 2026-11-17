import { defineConfig } from 'vitest/config';

// Load server/.env before evaluating test configuration.
try {
  process.loadEnvFile();
} catch {
  // Environment variables may be supplied by CI instead.
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
    setupFiles: ['test/setup.js'],
    globalSetup: ['test/helpers/global-setup.js'],
    env: { NODE_ENV: 'test' },

    // Integration tests share one database.
    // Do not let separate test files mutate it concurrently.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
