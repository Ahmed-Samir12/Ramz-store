import { describe, expect, it, vi } from 'vitest';

// The repositories are the last line against mass assignment and data leaks, so they are tested with a fake
// Prisma client that only records the arguments of each call. No database is needed.
vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));

const publicRepo = await import('../src/modules/catalog/catalog.repository.js');
const adminRepo = await import('../src/modules/catalog-admin/catalog-admin.repository.js');

const fakeDb = () => {
  const model = () => ({
    findMany: vi.fn(async () => []),
    findFirst: vi.fn(async () => null),
    findUnique: vi.fn(async () => null),
    create: vi.fn(async () => ({ id: 1 })),
    update: vi.fn(async () => ({ id: 1 })),
  });
  return {
    category: model(),
    serviceGroup: model(),
    service: model(),
    branch: model(),
  };
};

// Every field name a `select` tree asks for, with its path ("serviceGroups.services.slug").
function selected(select, prefix = '') {
  return Object.entries(select).flatMap(([key, value]) => {
    const path = prefix + key;
    if (value === true) return [path];
    return value?.select ? selected(value.select, `${path}.`) : [];
  });
}
const leaf = (path) => path.split('.').pop();

describe('public repository', () => {
  const calls = async () => {
    const db = fakeDb();
    await publicRepo.listCategoriesWithServices(db);
    await publicRepo.findCategoryBySlug('student', db);
    await publicRepo.findServiceBySlug('copy', db);
    return {
      list: db.category.findMany.mock.calls[0][0],
      category: db.category.findFirst.mock.calls[0][0],
      service: db.service.findFirst.mock.calls[0][0],
    };
  };

  it('never selects ids, foreign keys, the form, or the active flag', async () => {
    const { list, category, service } = await calls();
    for (const query of [list, category, service]) {
      for (const path of selected(query.select)) {
        expect(leaf(path)).not.toMatch(/^id$|Id$|^formSchema$|^active$|^createdAt$|^updatedAt$/);
      }
    }
  });

  it('selects exactly what the pages show', async () => {
    const { service } = await calls();
    expect(selected(service.select).sort()).toEqual(
      [
        'slug',
        'nameAr',
        'pricingModel',
        'priceHalalas',
        'priceUnitLabel',
        'descriptionAr',
        'requiredDocsAr',
        'serviceGroup.nameAr',
        'serviceGroup.category.slug',
        'serviceGroup.category.nameAr',
      ].sort(),
    );
  });

  it('filters inactive rows at every level', async () => {
    const { list, category, service } = await calls();
    expect(list.where).toEqual({ active: true });
    expect(category.where).toEqual({ slug: 'student', active: true });
    expect(service.where).toEqual({
      slug: 'copy',
      active: true,
      serviceGroup: { active: true, category: { active: true } },
    });
    for (const query of [list, category]) {
      const groups = query.select.serviceGroups;
      expect(groups.where).toEqual({ active: true });
      expect(groups.select.services.where).toEqual({ active: true });
    }
  });

  it('exports reads only', () => {
    expect(Object.keys(publicRepo).sort()).toEqual([
      'findCategoryBySlug',
      'findServiceBySlug',
      'listCategoriesWithServices',
    ]);
  });
});

describe('admin repository writes only the listed fields', () => {
  const extras = { id: 99, createdAt: 'x', updatedAt: 'x', isAdmin: true, passwordHash: 'x' };
  const dataOf = (fn) => fn.mock.calls[0][0].data;
  const present = (data) => Object.keys(data).filter((key) => data[key] !== undefined);

  it('create: a body with extra properties never reaches `data`', async () => {
    const db = fakeDb();
    await adminRepo.createCategory(
      { slug: 'c', nameAr: 'ن', sortOrder: 1, active: false, ...extras },
      db,
    );
    await adminRepo.createGroup(
      { categoryId: 1, slug: 'g', nameAr: 'ن', sortOrder: 1, active: false, ...extras },
      db,
    );
    await adminRepo.createService(
      {
        serviceGroupId: 1,
        slug: 's',
        nameAr: 'ن',
        descriptionAr: 'و',
        pricingModel: 'FIXED',
        priceHalalas: 100,
        priceUnitLabel: null,
        requiredDocsAr: [],
        formSchema: { fields: [] },
        sortOrder: 0,
        active: false,
        ...extras,
      },
      db,
    );
    await adminRepo.createBranch(
      { slug: 'b', nameAr: 'ن', addressAr: 'ع', weeklyHours: 'h', active: false, ...extras },
      db,
    );
    expect(present(dataOf(db.category.create)).sort()).toEqual(['nameAr', 'slug', 'sortOrder']);
    expect(present(dataOf(db.serviceGroup.create)).sort()).toEqual([
      'categoryId',
      'nameAr',
      'slug',
      'sortOrder',
    ]);
    expect(Object.keys(dataOf(db.service.create)).sort()).toEqual(
      [
        'serviceGroupId',
        'slug',
        'nameAr',
        'descriptionAr',
        'pricingModel',
        'priceHalalas',
        'priceUnitLabel',
        'requiredDocsAr',
        'formSchema',
        'sortOrder',
      ].sort(),
    );
    expect(present(dataOf(db.branch.create)).sort()).toEqual([
      'addressAr',
      'legacyWorkingHours',
      'nameAr',
      'slug',
      'weeklyHours',
    ]);
  });

  it('update: slug, id and a group move are not writable', async () => {
    const db = fakeDb();
    const body = { nameAr: 'ن', sortOrder: 2, active: true, slug: 'new', categoryId: 5, ...extras };
    await adminRepo.updateCategory(1, body, db);
    await adminRepo.updateGroup(1, body, db);
    await adminRepo.updateBranch(1, { ...body, addressAr: 'ع', weeklyHours: 'h' }, db);
    await adminRepo.updateService(1, { ...body, serviceGroupId: 2, priceHalalas: 5 }, db);
    for (const model of [db.category, db.serviceGroup, db.branch, db.service]) {
      const data = dataOf(model.update);
      for (const forbidden of ['slug', 'id', 'createdAt', 'isAdmin', 'passwordHash']) {
        expect(data).not.toHaveProperty(forbidden);
      }
    }
    expect(dataOf(db.category.update)).not.toHaveProperty('categoryId');
    expect(dataOf(db.serviceGroup.update)).not.toHaveProperty('categoryId');
    expect(dataOf(db.service.update).serviceGroupId).toBe(2); // a service CAN move; a group cannot
  });

  it('every read lists its fields with `select`', async () => {
    const db = fakeDb();
    await adminRepo.listCategories(db);
    await adminRepo.findCategory(1, db);
    await adminRepo.listGroups(db);
    await adminRepo.findGroup(1, db);
    await adminRepo.listServices(db);
    await adminRepo.findService(1, db);
    await adminRepo.listBranches(db);
    await adminRepo.findBranch(1, db);
    for (const model of [db.category, db.serviceGroup, db.service, db.branch]) {
      for (const fn of [model.findMany, model.findUnique]) {
        expect(fn.mock.calls[0][0].select).toBeTypeOf('object');
      }
    }
    // the list screen does not carry the large description and form
    expect(selected(db.service.findMany.mock.calls[0][0].select)).not.toContain('formSchema');
    expect(selected(db.service.findUnique.mock.calls[0][0].select)).toContain('formSchema');
  });
});
