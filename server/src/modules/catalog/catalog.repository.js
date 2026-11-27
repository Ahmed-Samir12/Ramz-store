import { prisma } from '../../database/prisma.js';

// Public reads only (T2.1). Two rules for every query in this file:
//  1. A service is public only if the service AND its group AND its category are active.
//  2. `select` lists exactly what the pages show. No ids, no formSchema (the booking form adds it in T2.3).

const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

const serviceListSelect = {
  slug: true,
  nameAr: true,
  pricingModel: true,
  priceHalalas: true,
  priceUnitLabel: true,
};

const categoryWithServicesSelect = {
  slug: true,
  nameAr: true,
  serviceGroups: {
    where: { active: true },
    orderBy: ORDER,
    select: {
      slug: true,
      nameAr: true,
      services: { where: { active: true }, orderBy: ORDER, select: serviceListSelect },
    },
  },
};

export function listCategoriesWithServices(db = prisma) {
  return db.category.findMany({
    where: { active: true },
    orderBy: ORDER,
    select: categoryWithServicesSelect,
  });
}

export function findCategoryBySlug(slug, db = prisma) {
  return db.category.findFirst({
    where: { slug, active: true },
    select: categoryWithServicesSelect,
  });
}

export function findServiceBySlug(slug, db = prisma) {
  return db.service.findFirst({
    where: { slug, active: true, serviceGroup: { active: true, category: { active: true } } },
    select: {
      ...serviceListSelect,
      descriptionAr: true,
      requiredDocsAr: true,
      serviceGroup: {
        select: { nameAr: true, category: { select: { slug: true, nameAr: true } } },
      },
    },
  });
}
