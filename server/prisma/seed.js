// Development seed (T1.3). Run with `npm run db:seed`. Safe to run any number of times.
//
// - Every row is keyed by its unique `slug` and written with upsert, so a second run changes nothing.
// - A re-run RESETS seeded rows to the values in seed-data.js (it overwrites admin edits made to them).
//   Rows removed from seed-data.js are NOT deleted; use `prisma migrate reset` for a clean dev database.
// - It never creates employees or admins: the first admin comes from `npm run admin:create` (T1.4),
//   so no default password ever exists.
import { prisma, runInTransaction } from '../src/database/prisma.js';
import { branches, categories, serviceGroups, services } from './seed-data.js';

export async function seedDatabase() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Database seeding is disabled in production.');
  }

  return runInTransaction(async (tx) => {
    const categoryIds = new Map();
    for (const category of categories) {
      const row = await tx.category.upsert({
        where: { slug: category.slug },
        update: { ...category, active: true },
        create: { ...category, active: true },
        select: { id: true, slug: true },
      });
      categoryIds.set(row.slug, row.id);
    }

    for (const branch of branches) {
      await tx.branch.upsert({
        where: { slug: branch.slug },
        update: { ...branch, legacyWorkingHours: null }, // ADR-061: structured hours replace any legacy text
        create: branch,
      });
    }

    const groupIds = new Map();
    for (const { categorySlug, ...group } of serviceGroups) {
      const data = { ...group, categoryId: categoryIds.get(categorySlug), active: true };
      const row = await tx.serviceGroup.upsert({
        where: { slug: group.slug },
        update: data,
        create: data,
        select: { id: true, slug: true },
      });
      groupIds.set(row.slug, row.id);
    }

    for (const { groupSlug, ...service } of services) {
      const data = { ...service, serviceGroupId: groupIds.get(groupSlug), active: true };
      await tx.service.upsert({
        where: { slug: service.slug },
        update: data,
        create: data,
      });
    }

    return {
      categories: categories.length,
      branches: branches.length,
      serviceGroups: serviceGroups.length,
      services: services.length,
    };
  });
}

// Run only when started from the command line, not when a test imports seedDatabase().
if (process.argv[1] === import.meta.filename) {
  try {
    const counts = await seedDatabase();
    console.info('Database seed completed:', counts);
  } catch (error) {
    // Print only the error name and message: Prisma errors can repeat the submitted data.
    console.error('Database seeding failed:', error?.name, error?.message?.split('\n').at(-1));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
