import { prisma } from '../../database/prisma.js';

// Login needs the hash to check the password. Nothing else should ever see it.
const loginSelect = {
  id: true,
  fullName: true,
  passwordHash: true,
  role: true,
  active: true,
  mustChangePassword: true,
  passwordChangedAt: true, // with createdAt: when a temporary password was issued (72-hour expiry, T8.1)
  createdAt: true,
};

// Every protected request needs this. No hash, no email: req.staff must be safe to pass around.
const sessionSelect = {
  id: true,
  fullName: true,
  role: true,
  active: true,
  branchId: true,
  mustChangePassword: true,
  passwordChangedAt: true,
};

export function findStaffForLogin(email) {
  return prisma.employee.findUnique({ where: { email }, select: loginSelect });
}

export function findStaffForSession(id) {
  return prisma.employee.findUnique({ where: { id }, select: sessionSelect });
}

// For "change my password": the hash is needed to check the current password.
export function findStaffForPasswordChange(id) {
  return prisma.employee.findUnique({
    where: { id },
    select: { id: true, active: true, passwordHash: true },
  });
}

// Saves a password the employee chose themselves. `passwordChangedAt` makes every older session invalid.
export function updateOwnPassword(id, passwordHash, db = prisma) {
  return db.employee.update({
    where: { id },
    data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date() },
    select: { id: true },
  });
}
