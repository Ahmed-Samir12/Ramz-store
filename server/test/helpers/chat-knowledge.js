// The seed catalog (prisma/seed-data.js) in the shape chat.repository.loadCatalog() returns, so the assistant can be
// tested on realistic data without a database. Everything in the seed is active.
import * as seed from '../../prisma/seed-data.js';
import { buildKnowledge } from '../../src/modules/chat/chat.knowledge.js';

export function seedRows() {
  const bySort = (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  return {
    categories: [...seed.categories].sort(bySort).map((category) => ({
      slug: category.slug,
      nameAr: category.nameAr,
      serviceGroups: seed.serviceGroups
        .filter((group) => group.categorySlug === category.slug)
        .sort(bySort)
        .map((group) => ({
          slug: group.slug,
          nameAr: group.nameAr,
          services: seed.services
            .filter((service) => service.groupSlug === group.slug)
            .sort(bySort)
            .map((service) => ({
              slug: service.slug,
              nameAr: service.nameAr,
              descriptionAr: service.descriptionAr,
              pricingModel: service.pricingModel,
              priceHalalas: service.priceHalalas,
              priceUnitLabel: service.priceUnitLabel,
              requiredDocsAr: service.requiredDocsAr,
            })),
        })),
    })),
    branches: seed.branches.map((branch) => ({
      nameAr: branch.nameAr,
      addressAr: branch.addressAr,
      workingHours: branch.workingHours,
    })),
  };
}

export const seedKnowledge = () => buildKnowledge(seedRows());
