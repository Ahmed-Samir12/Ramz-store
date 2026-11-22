import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { seedDatabase } from '../../prisma/seed.js';
import { branches, categories, serviceGroups, services } from '../../prisma/seed-data.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

async function counts() {
  const [category, branch, serviceGroup, service, employee] = await Promise.all([
    prisma.category.count(),
    prisma.branch.count(),
    prisma.serviceGroup.count(),
    prisma.service.count(),
    prisma.employee.count(),
  ]);
  return { category, branch, serviceGroup, service, employee };
}

integrationDescribe('database seed', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('creates the expected rows', async () => {
    await seedDatabase();

    expect(await counts()).toEqual({
      category: categories.length,
      branch: branches.length,
      serviceGroup: serviceGroups.length,
      service: services.length,
      employee: 0, // no default admin: ever
    });
  });

  it('is idempotent: running it twice changes nothing', async () => {
    await seedDatabase();
    const first = await counts();
    const firstIds = await prisma.service.findMany({
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    await seedDatabase();

    expect(await counts()).toEqual(first);
    expect(await prisma.service.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).toEqual(
      firstIds,
    );
  });

  it('puts every service under a group and every group under a category', async () => {
    await seedDatabase();

    const orphans = await prisma.service.count({
      where: { serviceGroup: { is: { active: false } } },
    });
    expect(orphans).toBe(0);

    const business = await prisma.category.findUniqueOrThrow({
      where: { slug: 'business' },
      select: { serviceGroups: { select: { services: { select: { slug: true } } } } },
    });
    const slugs = business.serviceGroups.flatMap((g) => g.services.map((s) => s.slug));
    expect(slugs).toContain('business-commercial-registration');
  });

  it('resets a seeded row that was edited, without creating a duplicate', async () => {
    await seedDatabase();
    await prisma.service.update({
      where: { slug: 'student-qiyas-registration' },
      data: { priceHalalas: 1 },
    });

    await seedDatabase();

    const service = await prisma.service.findUniqueOrThrow({
      where: { slug: 'student-qiyas-registration' },
    });
    expect(service.priceHalalas).toBe(5000);
    expect(await prisma.service.count()).toBe(services.length);
  });

  it('refuses to run in production', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(seedDatabase()).rejects.toThrow(/disabled in production/);
    } finally {
      process.env.NODE_ENV = previous;
    }
    expect(await counts()).toMatchObject({ category: 0, service: 0 });
  });
});
