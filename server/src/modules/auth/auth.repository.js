import { prisma } from '../../database/prisma.js';

const loginSelect = {
  id: true,
  fullName: true,
  passwordHash: true,
  role: true,
  active: true,
  mustChangePassword: true,
};

const sessionSelect = {
  id: true,
  fullName: true,
  role: true,
  active: true,
  branchId: true,
  mustChangePassword: true,
};

export function findStaffForLogin(email) {
  return prisma.employee.findUnique({
    where: { email },
    select: loginSelect,
  });
}

export function findStaffForSession(id) {
  return prisma.employee.findUnique({
    where: { id },
    select: sessionSelect,
  });
}
