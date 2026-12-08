import { prisma } from '../../database/prisma.js';

// T7.5 (ADR-046): the logged-in staff member's own account. The select is explicit: no passwordHash, no
// passwordChangedAt, no presence or lockout columns ever leave this file except through findForReauth.
const accountSelect = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  active: true,
  maxOpenTickets: true,
  createdAt: true,
  branch: { select: { id: true, nameAr: true } },
};

export function findAccount(id, db = prisma) {
  return db.employee.findUnique({ where: { id }, select: accountSelect });
}

// Only for checking the current password before an email change. The hash never leaves the service.
export function findForReauth(id, db = prisma) {
  return db.employee.findUnique({
    where: { id },
    select: { id: true, active: true, email: true, passwordHash: true },
  });
}

// `data` is built field by field by the service from a whitelist (fullName, email): no mass assignment.
export function updateAccount(id, data, db = prisma) {
  return db.employee.update({ where: { id }, data, select: accountSelect });
}
