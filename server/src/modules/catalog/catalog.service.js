// Public catalog (T2.1). Unknown and inactive look exactly the same: one NotFoundError, no hint.
import { NotFoundError } from '../../shared/errors.js';
import * as repo from './catalog.repository.js';

// A group with no active service is not worth showing.
function withoutEmptyGroups(category) {
  return {
    ...category,
    serviceGroups: category.serviceGroups.filter((group) => group.services.length > 0),
  };
}

export async function getCatalog() {
  const categories = await repo.listCategoriesWithServices();
  return { categories: categories.map(withoutEmptyGroups) };
}

export async function getCategory(slug) {
  const category = await repo.findCategoryBySlug(slug);
  if (!category) throw new NotFoundError();
  return { category: withoutEmptyGroups(category) };
}

export async function getService(slug) {
  const found = await repo.findServiceBySlug(slug);
  if (!found) throw new NotFoundError();
  const { serviceGroup, ...service } = found;
  return {
    service: { ...service, groupNameAr: serviceGroup.nameAr, category: serviceGroup.category },
  };
}
