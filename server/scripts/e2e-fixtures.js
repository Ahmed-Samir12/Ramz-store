// Test data for the end-to-end suite (T8.5, ADR-056). Local only, on a throw-away database:
//   node --env-file=.env scripts/e2e-fixtures.js setup      > ../e2e/.state.json
//   node --env-file=.env scripts/e2e-fixtures.js expire-due RZ-XXXXXXXX
//   node --env-file=.env scripts/e2e-fixtures.js teardown
// The e2e/playwright.config.js runs these with DATABASE_URL pointing at ramz_e2e. Never on staging or production.
//
// GUARD: refuses unless the database name ends in _e2e or _test. setup and teardown EMPTY every table of that
// database, so this guard is the only thing standing between a typo and a wiped database: keep it strict.
//
// setup creates the database if missing, runs the migrations, empties it, then creates one admin, one employee of a
// new branch, and one fixed-price service with no form fields. The password is random for each run and printed only
// in the JSON on stdout (e2e/.state.json, git-ignored, deleted by teardown).
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import pg from 'pg';

const [command, arg] = process.argv.slice(2);
const url = new URL(process.env.DATABASE_URL ?? '');
const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));

if (!/_(e2e|test)$/.test(database)) {
  process.stderr.write(`refusing: database "${database}" does not end in _e2e or _test\n`);
  process.exit(1);
}
const key = process.env.MOYASAR_SECRET_KEY ?? '';
if (key && !key.startsWith('sk_test_')) {
  process.stderr.write('refusing: the Moyasar secret key is not a test key (sk_test_)\n');
  process.exit(1);
}

async function createDatabaseIfMissing() {
  const admin = new URL(url);
  admin.pathname = '/postgres';
  admin.search = '';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      database,
    ]);
    // The name passed the guard above (letters, digits, underscore only), so quoting it is safe.
    if (rowCount === 0) await client.query(`CREATE DATABASE "${database}"`);
  } finally {
    await client.end();
  }
}

async function emptyAll(prisma) {
  await prisma.$executeRawUnsafe(`
    DO $$ DECLARE t text; BEGIN
      SELECT string_agg(format('%I', tablename), ', ') INTO t FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
      EXECUTE 'TRUNCATE TABLE ' || t || ' RESTART IDENTITY CASCADE';
    END $$`);
}

async function setup() {
  await createDatabaseIfMissing();
  // The Prisma CLI run by node itself: no shell, so nothing in the environment is interpreted as a command.
  const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  // Imported after the migrations: the Prisma client connects on first use.
  const { prisma } = await import('../src/database/prisma.js');
  const catalog = await import('../src/modules/catalog-admin/catalog-admin.service.js');
  const { hashPassword } = await import('../src/shared/password.js');
  try {
    await emptyAll(prisma);
    const password = randomBytes(18).toString('base64url');
    const passwordHash = await hashPassword(password);
    const admin = await prisma.employee.create({
      data: {
        email: 'e2e-admin@ramz.test',
        fullName: 'مدير الاختبار',
        passwordHash,
        role: 'ADMIN',
        mustChangePassword: false,
      },
    });
    const branch = await catalog.createBranch(admin.id, {
      slug: 'e2e-branch',
      nameAr: 'فرع الاختبار',
      addressAr: 'عنوان الاختبار',
      // ADR-061 shape: 8:00 ص – 11:00 م every day, Riyadh time.
      weeklyHours: Object.fromEntries(
        ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((day) => [
          day,
          [{ open: '08:00', close: '23:00' }],
        ]),
      ),
    });
    const employee = await prisma.employee.create({
      data: {
        email: 'e2e-employee@ramz.test',
        fullName: 'موظف الاختبار',
        passwordHash,
        role: 'EMPLOYEE',
        branchId: branch.id,
        mustChangePassword: false,
      },
    });
    const category = await catalog.createCategory(admin.id, {
      slug: 'e2e-category',
      nameAr: 'فئة الاختبار',
      sortOrder: 0,
    });
    const group = await catalog.createGroup(admin.id, {
      categoryId: category.id,
      slug: 'e2e-group',
      nameAr: 'مجموعة الاختبار',
      sortOrder: 0,
    });
    const service = await catalog.createService(admin.id, {
      serviceGroupId: group.id,
      slug: 'e2e-service',
      nameAr: 'خدمة الاختبار',
      descriptionAr: 'خدمة لاختبار الرحلة كاملة.',
      pricingModel: 'FIXED',
      priceHalalas: 1000, // 10 SAR: above Moyasar's minimum
      priceUnitLabel: null,
      requiredDocsAr: [],
      formSchema: { fields: [] },
      sortOrder: 0,
    });
    process.stdout.write(
      `${JSON.stringify({
        password,
        admin: admin.email,
        employee: employee.email,
        categorySlug: category.slug,
        serviceSlug: service.slug,
        serviceName: service.nameAr,
        branchName: branch.nameAr,
        payments: key.startsWith('sk_test_'),
      })}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

// Moves a ticket's deadline into the past, so the timeout sweeper times it out and the refund worker refunds it
// (the refund path, without waiting 24 hours). Only for a ticket of the e2e service.
async function expireDue(code) {
  const { prisma } = await import('../src/database/prisma.js');
  try {
    const changed = await prisma.$executeRaw`
      UPDATE tickets
      SET created_at = now() - interval '25 hours 5 minutes',
          paid_at = now() - interval '25 hours',
          due_at = now() - interval '1 minute'
      WHERE public_code = ${code} AND due_at IS NOT NULL
        AND service_id = (SELECT id FROM services WHERE slug = 'e2e-service')`;
    if (changed !== 1) throw new Error(`no e2e ticket with a deadline: ${code}`);
  } finally {
    await prisma.$disconnect();
  }
}

async function teardown() {
  const { prisma } = await import('../src/database/prisma.js');
  try {
    await emptyAll(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

try {
  if (command === 'setup') await setup();
  else if (command === 'expire-due' && arg) await expireDue(arg);
  else if (command === 'teardown') await teardown();
  else {
    process.stderr.write('usage: e2e-fixtures.js setup | expire-due CODE | teardown\n');
    process.exitCode = 1;
  }
} catch (err) {
  process.stderr.write(`e2e-fixtures: ${err.code ?? err.name}: ${err.message}\n`);
  process.exitCode = 1;
}
