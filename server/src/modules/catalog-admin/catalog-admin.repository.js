import { prisma } from '../../database/prisma.js';
import { weeklyHoursText } from '../../shared/branch-hours.js';
import { UNFINISHED_PAID_STATUSES } from '../../shared/ticket-status.js';

// Admin reads and writes for the catalog (T2.2). Unlike the public repository, these queries return
// inactive rows too, and include `id`. Every query lists its fields explicitly: `select` for what comes
// out, and a hand-written `data` object for what goes in (so an extra property can never reach the table).
// Each function takes an optional `db`: pass the `tx` of a transaction, or leave it to use `prisma`.

const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

// ---- categories ----------------------------------------------------------------------------------

const categorySelect = {
  id: true,
  slug: true,
  nameAr: true,
  sortOrder: true,
  active: true,
  _count: { select: { serviceGroups: true } },
};

export function listCategories(db = prisma) {
  return db.category.findMany({ select: categorySelect, orderBy: ORDER });
}

export function findCategory(id, db = prisma) {
  return db.category.findUnique({ where: { id }, select: categorySelect });
}

export function createCategory(data, db = prisma) {
  return db.category.create({
    data: { slug: data.slug, nameAr: data.nameAr, sortOrder: data.sortOrder },
    select: categorySelect,
  });
}

// No slug here: slugs are set on create only.
export function updateCategory(id, data, db = prisma) {
  return db.category.update({
    where: { id },
    data: { nameAr: data.nameAr, sortOrder: data.sortOrder, active: data.active },
    select: categorySelect,
  });
}

// ---- service groups ------------------------------------------------------------------------------

const groupSelect = {
  id: true,
  slug: true,
  nameAr: true,
  sortOrder: true,
  active: true,
  categoryId: true,
  category: { select: { nameAr: true, active: true } },
  _count: { select: { services: true } },
};

export function listGroups(db = prisma) {
  return db.serviceGroup.findMany({
    select: groupSelect,
    orderBy: [{ categoryId: 'asc' }, ...ORDER],
  });
}

export function findGroup(id, db = prisma) {
  return db.serviceGroup.findUnique({ where: { id }, select: groupSelect });
}

export function createGroup(data, db = prisma) {
  return db.serviceGroup.create({
    data: {
      categoryId: data.categoryId,
      slug: data.slug,
      nameAr: data.nameAr,
      sortOrder: data.sortOrder,
    },
    select: groupSelect,
  });
}

// A group never moves to another category, so `categoryId` is not accepted here.
export function updateGroup(id, data, db = prisma) {
  return db.serviceGroup.update({
    where: { id },
    data: { nameAr: data.nameAr, sortOrder: data.sortOrder, active: data.active },
    select: groupSelect,
  });
}

// ---- services ------------------------------------------------------------------------------------

// The list does not need the (large) description and form; the editor does.
const serviceListSelect = {
  id: true,
  slug: true,
  nameAr: true,
  pricingModel: true,
  priceHalalas: true,
  priceUnitLabel: true,
  sortOrder: true,
  active: true,
  serviceGroupId: true,
  serviceGroup: { select: { nameAr: true, category: { select: { nameAr: true } } } },
};
const serviceSelect = {
  ...serviceListSelect,
  descriptionAr: true,
  formSchema: true,
};

export function listServices(db = prisma) {
  return db.service.findMany({
    select: serviceListSelect,
    orderBy: [{ serviceGroupId: 'asc' }, ...ORDER],
  });
}

export function findService(id, db = prisma) {
  return db.service.findUnique({ where: { id }, select: serviceSelect });
}

export function createService(data, db = prisma) {
  return db.service.create({
    data: {
      serviceGroupId: data.serviceGroupId,
      slug: data.slug,
      nameAr: data.nameAr,
      descriptionAr: data.descriptionAr,
      pricingModel: data.pricingModel,
      priceHalalas: data.priceHalalas,
      priceUnitLabel: data.priceUnitLabel,
      // ADR-066: the platform no longer collects documents. The column stays for the previous release
      // (expand/contract); new services store an empty list and nothing reads it.
      requiredDocsAr: [],
      formSchema: data.formSchema,
      sortOrder: data.sortOrder,
    },
    select: serviceSelect,
  });
}

// `undefined` means "leave as it is" (Prisma skips it); `null` for priceUnitLabel means "clear it".
export function updateService(id, data, db = prisma) {
  return db.service.update({
    where: { id },
    data: {
      serviceGroupId: data.serviceGroupId,
      nameAr: data.nameAr,
      descriptionAr: data.descriptionAr,
      pricingModel: data.pricingModel,
      priceHalalas: data.priceHalalas,
      priceUnitLabel: data.priceUnitLabel,
      formSchema: data.formSchema,
      sortOrder: data.sortOrder,
      active: data.active,
    },
    select: serviceSelect,
  });
}

// Row lock for the length of the transaction. updateService reads the stored row, checks the rules against it and
// then writes; without the lock two admins could both pass the check against the same old row (for example one
// switches the service to PER_UNIT while the other removes its quantity field). Tagged template: parameterized.
export function lockService(id, db = prisma) {
  return db.$queryRaw`SELECT id FROM services WHERE id = ${id} FOR UPDATE`;
}

// ---- branches ------------------------------------------------------------------------------------

const branchSelect = {
  id: true,
  slug: true,
  nameAr: true,
  addressAr: true,
  weeklyHours: true,
  legacyWorkingHours: true,
  active: true,
};

export function listBranches(db = prisma) {
  return db.branch.findMany({ select: branchSelect, orderBy: [{ id: 'asc' }] });
}

export function findBranch(id, db = prisma) {
  return db.branch.findUnique({ where: { id }, select: branchSelect });
}

export function createBranch(data, db = prisma) {
  return db.branch.create({
    data: {
      slug: data.slug,
      nameAr: data.nameAr,
      addressAr: data.addressAr,
      weeklyHours: data.weeklyHours,
      legacyWorkingHours: weeklyHoursText(data.weeklyHours),
    },
    select: branchSelect,
  });
}

// ADR-061: marks the current transaction as written by this release, so the database trigger
// branches_text_hours_wins does not take the new text copy for an edit by the previous release. Transaction-local:
// call it inside the transaction that writes the branch.
export function markHoursWriter(db) {
  return db.$executeRaw`SELECT set_config('ramz.hours_writer', 'adr061', true)`;
}

export function updateBranch(id, data, db = prisma) {
  return db.branch.update({
    where: { id },
    data: {
      nameAr: data.nameAr,
      addressAr: data.addressAr,
      // ADR-061: the structured hours and their text copy are always written together (the database trigger
      // branches_text_hours_wins drops weekly_hours when only the text changes, which is what the previous release does).
      ...(data.weeklyHours === undefined
        ? {}
        : { weeklyHours: data.weeklyHours, legacyWorkingHours: weeklyHoursText(data.weeklyHours) }),
      active: data.active,
    },
    select: branchSelect,
  });
}

// ---- checks used before a branch is switched off -------------------------------------------------

// Takes a row lock on the branch until the transaction ends. Code that puts an employee or a ticket INTO
// a branch must take `FOR SHARE` on the same row, so "deactivate" and "assign" can never interleave.
// (Kept on purpose until M3/M4 exist: see the TODO in ADR-023.)
export function lockBranch(id, db = prisma) {
  return db.$queryRaw`SELECT id FROM branches WHERE id = ${id} FOR UPDATE`;
}

export function countActiveEmployees(branchId, db = prisma) {
  return db.employee.count({ where: { branchId, active: true } });
}

// A ticket that is paid but not finished still belongs to a branch: waiting, assigned or in progress.
export function countUnfinishedTickets(branchId, db = prisma) {
  return db.ticket.count({
    where: { branchId, status: { in: UNFINISHED_PAID_STATUSES } },
  });
}
