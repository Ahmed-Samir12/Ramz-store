import { prisma } from '../../database/prisma.js';

// What the chat assistant may know (ADR-043): the PUBLIC catalog only. Same "active" rule as modules/catalog: a
// service counts only if the service, its group and its category are active. Explicit `select`: no ids, no form
// definitions, nothing about tickets or people.
const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

const serviceSelect = {
  slug: true,
  nameAr: true,
  descriptionAr: true,
  pricingModel: true,
  priceHalalas: true,
  priceUnitLabel: true,
  requiredDocsAr: true,
};

export async function loadCatalog(db = prisma) {
  const [categories, branches] = await Promise.all([
    db.category.findMany({
      where: { active: true },
      orderBy: ORDER,
      select: {
        slug: true,
        nameAr: true,
        serviceGroups: {
          where: { active: true },
          orderBy: ORDER,
          select: {
            slug: true,
            nameAr: true,
            services: { where: { active: true }, orderBy: ORDER, select: serviceSelect },
          },
        },
      },
    }),
    db.branch.findMany({
      where: { active: true },
      orderBy: [{ id: 'asc' }],
      select: { nameAr: true, addressAr: true, weeklyHours: true, legacyWorkingHours: true },
    }),
  ]);
  return { categories, branches };
}
