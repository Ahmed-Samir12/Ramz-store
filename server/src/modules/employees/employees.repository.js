import { prisma } from '../../database/prisma.js';

// The statuses that count as "open work" (the same definition as the glossary in requirements.md).
export const OPEN_TICKET_STATUSES = ['ASSIGNED', 'IN_PROGRESS'];

// What an admin screen may see. No passwordHash, ever.
const employeeSelect = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  active: true,
  branchId: true,
  branch: { select: { id: true, nameAr: true } },
  maxOpenTickets: true,
  mustChangePassword: true,
  createdAt: true,
  _count: { select: { tickets: { where: { status: { in: OPEN_TICKET_STATUSES } } } } },
};

// Every function takes an optional `db`: pass the `tx` of a transaction, or leave it for the plain client.

export function listEmployees(db = prisma) {
  return db.employee.findMany({
    select: employeeSelect,
    orderBy: [{ active: 'desc' }, { fullName: 'asc' }],
  });
}

export function findEmployeeById(id, db = prisma) {
  return db.employee.findUnique({ where: { id }, select: employeeSelect });
}

// FOR SHARE (ADR-023 decision 7): waits for a branch deactivation in progress and then re-reads the row, so an
// employee can never be created in, or moved to, a branch that is being switched off. Tagged template: parameterized.
export async function findActiveBranch(id, db = prisma) {
  const rows = await db.$queryRaw`
    SELECT id FROM branches WHERE id = ${id} AND active = TRUE FOR SHARE
  `;
  return rows[0] ?? null;
}

export function createEmployee(data, db = prisma) {
  return db.employee.create({ data, select: employeeSelect });
}

export function updateEmployee(id, data, db = prisma) {
  return db.employee.update({ where: { id }, data, select: employeeSelect });
}

export function setActive(id, active, db = prisma) {
  return db.employee.update({ where: { id }, data: { active }, select: { id: true } });
}

export function countOpenTickets(employeeId, db = prisma) {
  return db.ticket.count({ where: { employeeId, status: { in: OPEN_TICKET_STATUSES } } });
}

// An admin-made password: the employee must replace it, and every older session of theirs dies.
export function setTemporaryPassword(id, passwordHash, db = prisma) {
  return db.employee.update({
    where: { id },
    data: { passwordHash, mustChangePassword: true, passwordChangedAt: new Date() },
    select: { id: true },
  });
}
