import { prisma } from '../../database/prisma.js';
import { OPEN_TICKET_STATUSES } from '../employees/employees.repository.js';

// Admin reads and writes for the catalog (T2.2). Unlike the public repository, these queries return
// inactive rows too, and include `id`. Every query lists its fields with `select`.

const ORDER = [{ sortOrder: 'asc' }, { id: 'asc' }];

// The same four operations for every table: only the model name and the selected fields change.
function crud(model, { select, listSelect = select, orderBy = ORDER }) {
  return {
    list: (db = prisma) => db[model].findMany({ select: listSelect, orderBy }),
    find: (id, db = prisma) => db[model].findUnique({ where: { id }, select }),
    create: (data, db = prisma) => db[model].create({ data, select }),
    update: (id, data, db = prisma) => db[model].update({ where: { id }, data, select }),
  };
}

export const categories = crud('category', {
  select: {
    id: true,
    slug: true,
    nameAr: true,
    sortOrder: true,
    active: true,
    _count: { select: { serviceGroups: true } },
  },
});

export const groups = crud('serviceGroup', {
  select: {
    id: true,
    slug: true,
    nameAr: true,
    sortOrder: true,
    active: true,
    categoryId: true,
    category: { select: { nameAr: true } },
    _count: { select: { services: true } },
  },
  orderBy: [{ categoryId: 'asc' }, ...ORDER],
});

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

export const services = crud('service', {
  // The editor needs everything; the list does not need the (large) description and form.
  select: { ...serviceListSelect, descriptionAr: true, requiredDocsAr: true, formSchema: true },
  listSelect: serviceListSelect,
  orderBy: [{ serviceGroupId: 'asc' }, ...ORDER],
});

export const branches = crud('branch', {
  select: { id: true, slug: true, nameAr: true, addressAr: true, workingHours: true, active: true },
  orderBy: [{ id: 'asc' }],
});

// ---- checks used before a branch is switched off -------------------------------------------------

// Takes a row lock on the branch until the transaction ends. Code that puts an employee or a ticket INTO
// a branch must take `FOR SHARE` on the same row, so "deactivate" and "assign" can never interleave.
export function lockBranch(id, db = prisma) {
  return db.$queryRaw`SELECT id FROM branches WHERE id = ${id} FOR UPDATE`;
}

export function countActiveEmployees(branchId, db = prisma) {
  return db.employee.count({ where: { branchId, active: true } });
}

// A ticket that is paid but not finished still belongs to a branch: waiting, assigned or in progress.
export function countUnfinishedTickets(branchId, db = prisma) {
  return db.ticket.count({
    where: { branchId, status: { in: ['PAID_UNASSIGNED', ...OPEN_TICKET_STATUSES] } },
  });
}
