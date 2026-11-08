import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env by itself. Load it here for CLI commands (migrate, studio).
// In CI and production the variables come from the real environment and .env does not exist.
try {
  process.loadEnvFile();
} catch {
  // no .env file: fine
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // May be undefined for `prisma generate`; migrate commands need it.
  datasource: { url: process.env.DATABASE_URL },
});
