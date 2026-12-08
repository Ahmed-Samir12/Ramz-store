import { prisma } from '../../database/prisma.js';

// T7.5 (ADR-046): the logged-in staff member's own account. The select is explicit: no passwordHash, no
// passwordChangedAt, no presence or lockout columns, no email-change token hash ever leave this file except through
// findForReauth and findPendingChange.
const accountSelect = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  active: true,
  maxOpenTickets: true,
  createdAt: true,
  pendingEmail: true, // ADR-047: shown to the account's owner only
  emailChangeExpiresAt: true,
  branch: { select: { id: true, nameAr: true } },
};

const CLEAR_PENDING = {
  pendingEmail: null,
  emailChangeTokenHash: null,
  emailChangeExpiresAt: null,
};

export function findAccount(id, db = prisma) {
  return db.employee.findUnique({ where: { id }, select: accountSelect });
}

// Only for checking the current password before an email change. The hash never leaves the service.
export function findForReauth(id, db = prisma) {
  return db.employee.findUnique({
    where: { id },
    select: { id: true, active: true, email: true, fullName: true, passwordHash: true },
  });
}

// `data` is built field by field by the service from a whitelist (fullName, the pending-change columns): no mass
// assignment.
export function updateAccount(id, data, db = prisma) {
  return db.employee.update({ where: { id }, data, select: accountSelect });
}

export async function emailInUse(email, db = prisma) {
  return (await db.employee.count({ where: { email } })) > 0;
}

// ADR-047. Only to check a confirmation token. The hash never leaves the service.
export function findPendingChange(id, db = prisma) {
  return db.employee.findUnique({
    where: { id },
    select: {
      id: true,
      active: true,
      pendingEmail: true,
      emailChangeTokenHash: true,
      emailChangeExpiresAt: true,
    },
  });
}

// Applies a pending change ONLY if it is still the same one (same token hash) and not expired, in one statement, so
// two confirmations or a confirmation racing a cancel cannot both win. Returns how many rows changed (0 or 1).
export async function applyPendingChange(id, tokenHash, email, db = prisma) {
  const { count } = await db.employee.updateMany({
    where: {
      id,
      active: true,
      emailChangeTokenHash: tokenHash,
      pendingEmail: email,
      emailChangeExpiresAt: { gt: new Date() },
    },
    data: { email, ...CLEAR_PENDING },
  });
  return count;
}

export async function clearPendingChange(id, db = prisma) {
  const { count } = await db.employee.updateMany({
    where: { id, pendingEmail: { not: null } },
    data: CLEAR_PENDING,
  });
  return count;
}

// ADR-047: the two staff emails go through the same outbox as the customer emails (ADR-014): written in the same
// transaction as the change, sent by the worker. No ticket_id. The confirmation row carries the raw token until it is
// sent (the worker blanks it then); the link itself is built by the template from BASE_URL.
export function queueEmail(kind, toEmail, templateData, db = prisma) {
  return db.$executeRaw`
    INSERT INTO email_outbox (kind, to_email, template_data)
    VALUES (${kind}::"EmailKind", ${toEmail}, ${JSON.stringify(templateData)}::jsonb)
  `;
}
