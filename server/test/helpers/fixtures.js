import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/database/prisma.js';
import { generateTicketCode } from '../../src/modules/booking/ticket-code.js';
import { generateRequestRef } from '../../src/modules/service-requests/service-requests.reference.js';
import * as catalog from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { hashPassword } from '../../src/shared/password.js';
import { WEEK_9_TO_5 } from './hours.js';

// Shared builders for integration tests that need a branch, staff, tickets and payments. Every builder writes a row
// that satisfies the CHECK constraints of its status (for example IN_PROGRESS needs started_at). Call resetDb() first.

export const MIN = 60 * 1000;
export const HOUR = 60 * MIN;
export const PASSWORD = 'correct horse battery staple';

let hashed; // argon2 is slow on purpose: hash once per test run
let seq = 0;
const next = () => (seq += 1);

export async function createCatalog() {
  const category = await catalog.createCategory(1, { slug: 'c', nameAr: 'ت', sortOrder: 0 });
  const group = await catalog.createGroup(1, {
    categoryId: category.id,
    slug: 'g',
    nameAr: 'م',
    sortOrder: 0,
  });
  const service = await catalog.createService(1, {
    serviceGroupId: group.id,
    slug: 'copy',
    nameAr: 'تصوير',
    descriptionAr: 'وصف',
    pricingModel: 'FIXED',
    priceHalalas: 500,
    priceUnitLabel: null,
    requiredDocsAr: [],
    formSchema: { fields: [] },
    sortOrder: 0,
  });
  const branch = await catalog.createBranch(1, {
    slug: 'b1',
    nameAr: 'فرع',
    addressAr: 'عنوان',
    weeklyHours: WEEK_9_TO_5,
  });
  return { service, branch };
}

export function createBranch(slug, over = {}) {
  return prisma.branch.create({
    data: { slug, nameAr: `فرع ${slug}`, addressAr: 'عنوان', weeklyHours: WEEK_9_TO_5, ...over },
  });
}

// Staff with a real argon2 hash of PASSWORD, so tests can log in through the real login route.
// Defaults: an EMPLOYEE of ctx.branch who is online (last_seen_at now) and has already changed the password.
export async function createStaff(ctx, over = {}) {
  hashed ??= await hashPassword(PASSWORD);
  const n = next();
  const role = over.role ?? 'EMPLOYEE';
  return prisma.employee.create({
    data: {
      email: `${role.toLowerCase()}${n}@ramz.test`,
      fullName: `${role === 'ADMIN' ? 'مدير' : 'موظف'} ${n}`,
      passwordHash: hashed,
      role,
      branchId: role === 'ADMIN' ? null : ctx.branch.id,
      mustChangePassword: false,
      lastSeenAt: new Date(),
      ...over,
    },
  });
}

// The times a ticket needs for a given status. Defaults: paid 1 hour ago, due 23 hours from now.
const TIMED_OUT_CHAIN = ['TIMED_OUT', 'REFUND_PENDING', 'REFUND_FAILED', 'REFUNDED'];

function timesFor(status, over = {}) {
  // A timed-out ticket was paid 25 hours ago and its deadline passed 1 hour ago.
  const late = TIMED_OUT_CHAIN.includes(status);
  const paidAt = over.paidAt ?? new Date(Date.now() - (late ? 25 : 1) * HOUR);
  const times = { paidAt, dueAt: over.dueAt ?? new Date(paidAt.getTime() + 24 * HOUR) };
  if (['ASSIGNED', 'IN_PROGRESS'].includes(status)) times.assignedAt = paidAt;
  if (status === 'IN_PROGRESS' || status === 'COMPLETED') times.startedAt = paidAt;
  if (status === 'COMPLETED') times.completedAt = new Date();
  if (late) times.timedOutAt = new Date();
  return times;
}

export function createTicket(ctx, over = {}) {
  const status = over.status ?? 'PAID_UNASSIGNED';
  const unpaid = status === 'UNPAID' || status === 'CANCELLED';
  return prisma.ticket.create({
    data: {
      publicCode: generateTicketCode(), // a real, valid code (the routes validate its format)
      serviceId: ctx.service.id,
      serviceNameSnapshot: 'تصوير',
      priceHalalas: 500,
      branchId: ctx.branch.id,
      customerName: 'عميل سري',
      customerPhone: '966501234567',
      customerEmail: 'secret-customer@example.com',
      details: { fields: [], values: {} },
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
      ...(unpaid ? {} : timesFor(status, over)),
      ...over,
    },
  });
}

export function createPayment(ticketId, over = {}) {
  return prisma.payment.create({
    data: {
      ticketId,
      amountHalalas: 500,
      status: 'PAID',
      paidAt: new Date(),
      gatewayId: randomUUID(),
      ...over,
    },
  });
}

export const ticketRow = (id) => prisma.ticket.findUniqueOrThrow({ where: { id } });
export const refundRow = (id) => prisma.refund.findUniqueOrThrow({ where: { id } });
export const eventsOf = (ticketId) =>
  prisma.ticketEvent.findMany({ where: { ticketId }, orderBy: { id: 'asc' } });
export const eventTypes = async (ticketId) => (await eventsOf(ticketId)).map((e) => e.type);
export const auditRows = (action) =>
  prisma.auditLog.findMany({ where: { action }, orderBy: { id: 'asc' } });

// ADR-066: a customer service request row in the group of ctx.service. Defaults: PENDING, a valid reference, the same
// customer phone as createTicket. `daysAgo` moves created_at back (retention tests).
export function createServiceRequest(ctx, { daysAgo = 0, ...over } = {}) {
  return prisma.serviceRequest.create({
    data: {
      publicRef: generateRequestRef(),
      serviceGroupId: ctx.service.serviceGroupId,
      customerName: 'طالب خدمة سري',
      customerPhone: '966501234567',
      requestedName: 'خدمة جديدة',
      description: 'وصف سري للخدمة المطلوبة من العميل.',
      createdAt: new Date(Date.now() - daysAgo * 24 * HOUR),
      ...over,
    },
  });
}
