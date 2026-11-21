import { prisma } from '../src/database/prisma.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const catalogPath = path.join(currentDirectory, 'catalog.seed.json');

  const catalogContent = await readFile(catalogPath, 'utf8');
  const catalog = JSON.parse(catalogContent);
  const categoryIds = new Map();

  // 1. Seed categories
  for (const category of catalog.categories) {
    const saved = await prisma.category.upsert({
      where: { slug: category.slug },
      update: {
        nameAr: category.nameAr,
        sortOrder: category.sortOrder,
        active: category.active,
      },
      create: category,
      select: { id: true, slug: true },
    });

    categoryIds.set(saved.slug, saved.id);
  }

  // 2. Seed branches
  for (const branch of catalog.branches) {
    await prisma.branch.upsert({
      where: { slug: branch.slug },
      update: {
        nameAr: branch.nameAr,
        addressAr: branch.addressAr,
        workingHours: branch.workingHours,
        phone: branch.phone,
        active: branch.active,
      },
      create: branch,
    });
  }

  // 3. Seed service groups and their services
  let groupCount = 0;
  let serviceCount = 0;

  for (const group of catalog.groups) {
    const categoryId = categoryIds.get(group.category);

    if (!categoryId) {
      throw new Error(`Unknown category "${group.category}" in group "${group.slug}"`);
    }

    const savedGroup = await prisma.serviceGroup.upsert({
      where: { slug: group.slug },
      update: {
        categoryId,
        nameAr: group.nameAr,
        sortOrder: group.sortOrder,
        active: true,
      },
      create: {
        slug: group.slug,
        nameAr: group.nameAr,
        sortOrder: group.sortOrder,
        active: true,
        categoryId,
      },
      select: { id: true },
    });

    groupCount++;

    for (const service of group.services) {
      await prisma.service.upsert({
        where: { slug: service.slug },
        update: {
          serviceGroupId: savedGroup.id,
          nameAr: service.nameAr,
          descriptionAr: service.descriptionAr,
          pricingModel: service.pricingModel,
          priceHalalas: service.priceHalalas,
          priceUnitLabel: service.priceUnitLabel,
          requiredDocsAr: service.requiredDocsAr,
          formSchema: service.formSchema,
          active: service.active,
          sortOrder: service.sortOrder,
        },
        create: {
          ...service,
          serviceGroupId: savedGroup.id,
        },
      });

      serviceCount++;
    }
  }

  console.info(
    `Seed complete: ${catalog.categories.length} categories, ` +
      `${groupCount} groups, ${serviceCount} services, ` +
      `${catalog.branches.length} branches.`,
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
