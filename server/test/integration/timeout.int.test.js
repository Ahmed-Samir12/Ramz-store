import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { sweepExpiredTickets } from '../../src/modules/tickets/timeout.service.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
let ctx;
let seq = 0;

async function setup() {
  const category = await admin.createCategory(1, { slug: 'c', nameAr: 'ت', sortOrder: 0 });
  const group = await admin.createGroup(1, {
    categoryId: category.id,
    slug: 'g',
    nameAr: 'م',
    sortOrder: 0,
  });
  const service = await admin.createService(1, {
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
  const branch = await admin.createBranch(1, {
    slug: 'b1',
    nameAr: 'فرع',
    addressAr: 'عنوان',
    workingHours: '9-5',
  });
  return { service, branch };
}

function emp(name, over = {}) {
  seq += 1;
  return prisma.employee.create({
    data: {
      email: `${name}${seq}@ramz.test`.toLowerCase(),
      fullName: name,
      passwordHash: 'x',
      role: 'EMPLOYEE',
      branchId: ctx.branch.id,
      lastSeenAt: new Date(),
      ...over,
    },
  });
}

// Defaults to a paid ticket nobody took, whose deadline passed 2 hours ago.
function ticket(over = {}) {
  seq += 1;
  const paidAt = new Date(Date.now() - 26 * HOUR);
  return prisma.ticket.create({
    data: {
      publicCode: `RZ-TMO${String(seq).padStart(5, '0')}`,
      serviceId: ctx.service.id,
      serviceNameSnapshot: 'تصوير',
      priceHalalas: 500,
      branchId: ctx.branch.id,
      customerName: 'عميل',
      customerPhone: '966501234567',
      customerEmail: 'c@example.com',
      details: {},
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
      status: 'PAID_UNASSIGNED',
      paidAt,
      dueAt: new Date(Date.now() - 2 * HOUR),
      ...over,
    },
  });
}

const paidPayment = (ticketId) =>
  prisma.payment.create({
    data: {
      ticketId,
      amountHalalas: 500,
      status: 'PAID',
      paidAt: new Date(),
      gatewayId: randomUUID(),
    },
  });

// Seeds `count` expired paid tickets, each with a PAID payment, in 3 queries instead of 2 x count.
async function seedExpiredTickets(count) {
  const paidAt = new Date(Date.now() - 26 * HOUR);
  const dueAt = new Date(Date.now() - 2 * HOUR);
  const codes = Array.from({ length: count }, () => {
    seq += 1;
    return `RZ-TMO${String(seq).padStart(5, '0')}`;
  });

  await prisma.ticket.createMany({
    data: codes.map((publicCode) => ({
      publicCode,
      serviceId: ctx.service.id,
      serviceNameSnapshot: 'تصوير',
      priceHalalas: 500,
      branchId: ctx.branch.id,
      customerName: 'عميل',
      customerPhone: '966501234567',
      customerEmail: 'c@example.com',
      details: {},
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
      status: 'PAID_UNASSIGNED',
      paidAt,
      dueAt,
    })),
  });

  const rows = await prisma.ticket.findMany({
    where: { publicCode: { in: codes } },
    select: { id: true },
  });
  await prisma.payment.createMany({
    data: rows.map(({ id }) => ({
      ticketId: id,
      amountHalalas: 500,
      status: 'PAID',
      paidAt: new Date(),
      gatewayId: randomUUID(),
    })),
  });
}

const eventTypes = async (ticketId) =>
  (await prisma.ticketEvent.findMany({ where: { ticketId }, orderBy: { id: 'asc' } })).map(
    (e) => e.type,
  );

integrationDescribe('deadline sweeper (T4.9) on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
  });

  it('times out an unassigned ticket, queues the refund and the email, in one step', async () => {
    const t = await ticket();
    const p = await paidPayment(t.id);

    expect(await sweepExpiredTickets()).toBe(1);

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('REFUND_PENDING');
    expect(row.timedOutAt).toBeInstanceOf(Date);
    expect(await eventTypes(t.id)).toEqual(['timed_out', 'refund_requested']);
    const [timedOut] = await prisma.ticketEvent.findMany({
      where: { ticketId: t.id, type: 'timed_out' },
    });
    expect(timedOut.data).toEqual({ unassigned: true });
    expect(await prisma.refund.findUniqueOrThrow({ where: { paymentId: p.id } })).toMatchObject({
      status: 'PENDING',
      amountHalalas: 500,
    });
    const mail = await prisma.emailOutbox.findMany();
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ kind: 'TICKET_TIMED_OUT', ticketId: t.id, status: 'PENDING' });
    expect(mail[0].templateData).not.toHaveProperty('customerPhone');
  });

  it('names the employee in the note, and frees their capacity for a waiting ticket', async () => {
    const sara = await emp('Sara', { maxOpenTickets: 1 });
    const stuck = await ticket({
      status: 'ASSIGNED',
      employeeId: sara.id,
      assignedAt: new Date(Date.now() - 25 * HOUR),
    });
    await paidPayment(stuck.id);
    const paidAt = new Date(Date.now() - 5 * MIN);
    const waiting = await ticket({ paidAt, dueAt: new Date(paidAt.getTime() + 24 * HOUR) });

    expect(await sweepExpiredTickets()).toBe(1);

    const [note] = await prisma.ticketEvent.findMany({
      where: { ticketId: stuck.id, type: 'timed_out' },
    });
    expect(note.data).toEqual({ employeeId: sara.id, employeeName: 'Sara' });
    const next = await prisma.ticket.findUniqueOrThrow({ where: { id: waiting.id } });
    expect(next).toMatchObject({ status: 'ASSIGNED', employeeId: sara.id });
  });

  it('never touches an unexpired, completed or already handled ticket', async () => {
    const paidAt = new Date(Date.now() - 5 * MIN);
    const fresh = await ticket({ paidAt, dueAt: new Date(paidAt.getTime() + 24 * HOUR) });
    const done = await ticket({
      status: 'COMPLETED',
      completedAt: new Date(Date.now() - 3 * HOUR),
    });

    expect(await sweepExpiredTickets()).toBe(0);

    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe(
      'PAID_UNASSIGNED',
    );
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: done.id } })).status).toBe(
      'COMPLETED',
    );
    expect(await prisma.ticketEvent.count()).toBe(0);
  });

  it('a second run changes nothing', async () => {
    const t = await ticket();
    await paidPayment(t.id);
    await sweepExpiredTickets();
    expect(await sweepExpiredTickets()).toBe(0);
    expect(await eventTypes(t.id)).toEqual(['timed_out', 'refund_requested']);
    expect(await prisma.refund.count()).toBe(1);
    expect(await prisma.emailOutbox.count()).toBe(1);
  });

  it('a ticket without a PAID payment is timed out but gets no refund and no email', async () => {
    const t = await ticket();
    expect(await sweepExpiredTickets()).toBe(1);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).status).toBe(
      'TIMED_OUT',
    );
    expect(await prisma.refund.count()).toBe(0);
    expect(await prisma.emailOutbox.count()).toBe(0);
    const [note] = await prisma.ticketEvent.findMany({
      where: { ticketId: t.id, type: 'timed_out' },
    });
    expect(note.data).toMatchObject({ noPaidPayment: true });
  });

  it('three sweepers at the same time time out each of 30 tickets exactly once', async () => {
    await seedExpiredTickets(30);

    const counts = await Promise.all([
      sweepExpiredTickets(),
      sweepExpiredTickets(),
      sweepExpiredTickets(),
    ]);

    expect(counts.reduce((sum, n) => sum + n, 0)).toBe(30);
    expect(await prisma.ticketEvent.count({ where: { type: 'timed_out' } })).toBe(30);
    expect(await prisma.refund.count()).toBe(30);
    expect(await prisma.emailOutbox.count()).toBe(30);
    expect(await prisma.ticket.count({ where: { status: 'REFUND_PENDING' } })).toBe(30);
  }, 30_000);
});
