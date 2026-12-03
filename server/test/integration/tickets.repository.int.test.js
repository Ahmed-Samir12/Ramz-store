import { beforeEach, describe, expect, it } from 'vitest';
import { prisma, runInTransaction } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { TICKET_STATUSES, TRANSITIONS } from '../../src/modules/tickets/ticket-state.js';
import * as tickets from '../../src/modules/tickets/tickets.repository.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const DAY = 24 * 60 * 60 * 1000;
let ctx;
let n = 0;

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
    slug: 'b',
    nameAr: 'فرع',
    addressAr: 'عنوان',
    workingHours: '9-5',
  });
  const mk = (email) =>
    prisma.employee.create({
      data: { email, fullName: email, passwordHash: 'x', role: 'EMPLOYEE', branchId: branch.id },
    });
  return {
    service,
    branch,
    owner: await mk('owner@ramz.test'),
    other: await mk('other@ramz.test'),
  };
}

function ticket(data = {}) {
  n += 1;
  return prisma.ticket.create({
    data: {
      publicCode: `RZ-TKT${String(n).padStart(5, '0')}`,
      serviceId: ctx.service.id,
      serviceNameSnapshot: 'x',
      priceHalalas: 500,
      branchId: ctx.branch.id,
      customerName: 'n',
      customerPhone: '966501234567',
      customerEmail: 'e@example.com',
      details: {},
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
      ...data,
    },
  });
}

const run = (fn) => runInTransaction(fn);
const row = (id) => prisma.ticket.findUniqueOrThrow({ where: { id } });
const events = async (id) =>
  (await prisma.ticketEvent.findMany({ where: { ticketId: id }, orderBy: { id: 'asc' } })).map(
    (e) => e.type,
  );

integrationDescribe('tickets.repository on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
  });

  it('the table has exactly the statuses of the database enum', async () => {
    const rows = await prisma.$queryRaw`SELECT unnest(enum_range(NULL::"TicketStatus"))::text AS s`;
    expect(rows.map((r) => r.s).sort()).toEqual([...TICKET_STATUSES].sort());
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...TICKET_STATUSES].sort());
  });

  it('walks the whole happy path and writes one event per step', async () => {
    const t = await ticket();
    expect(await run((tx) => tickets.markPaid(tx, t.id, {}))).toBe(true);
    const paid = await row(t.id);
    expect(paid.dueAt.getTime() - paid.paidAt.getTime()).toBe(DAY);
    expect(await run((tx) => tickets.assign(tx, t.id, ctx.owner.id, {}))).toBe(true);
    expect(await run((tx) => tickets.start(tx, t.id, ctx.owner.id))).toBe(true);
    expect(await run((tx) => tickets.complete(tx, t.id, ctx.owner.id))).toBe(true);
    expect((await row(t.id)).status).toBe('COMPLETED');
    expect(await events(t.id)).toEqual(['payment_confirmed', 'assigned', 'started', 'completed']);
  });

  it('refuses from a wrong status: nothing changes, no event', async () => {
    const t = await ticket();
    expect(await run((tx) => tickets.assign(tx, t.id, ctx.owner.id, {}))).toBe(false); // UNPAID, not paid
    expect(await run((tx) => tickets.complete(tx, t.id, ctx.owner.id))).toBe(false);
    expect((await row(t.id)).status).toBe('UNPAID');
    expect(await events(t.id)).toEqual([]);
  });

  it('only the owner may start or complete', async () => {
    const t = await ticket();
    await run((tx) => tickets.markPaid(tx, t.id, {}));
    await run((tx) => tickets.assign(tx, t.id, ctx.owner.id, {}));
    expect(await run((tx) => tickets.start(tx, t.id, ctx.other.id))).toBe(false);
    await run((tx) => tickets.start(tx, t.id, ctx.owner.id));
    expect(await run((tx) => tickets.complete(tx, t.id, ctx.other.id))).toBe(false);
    expect((await row(t.id)).status).toBe('IN_PROGRESS');
  });

  it('start and complete are refused after the deadline, and the sweeper step then works', async () => {
    const past = new Date(Date.now() - 2 * DAY);
    const t = await ticket({
      status: 'IN_PROGRESS',
      employeeId: ctx.owner.id,
      paidAt: past,
      dueAt: new Date(Date.now() - DAY),
      assignedAt: past,
      startedAt: past,
    });
    expect(await run((tx) => tickets.complete(tx, t.id, ctx.owner.id))).toBe(false);
    expect(await run((tx) => tickets.markTimedOut(tx, t.id, { employeeId: ctx.owner.id }))).toBe(
      true,
    );
    expect((await row(t.id)).status).toBe('TIMED_OUT');
  });

  it('a ticket whose deadline has NOT passed cannot be timed out', async () => {
    const t = await ticket();
    await run((tx) => tickets.markPaid(tx, t.id, {}));
    expect(await run((tx) => tickets.markTimedOut(tx, t.id, { unassigned: true }))).toBe(false);
  });

  it('the refund chain, including a failed refund that is retried', async () => {
    const past = new Date(Date.now() - 2 * DAY);
    const t = await ticket({
      status: 'PAID_UNASSIGNED',
      paidAt: past,
      dueAt: new Date(Date.now() - DAY),
    });
    expect(await run((tx) => tickets.markTimedOut(tx, t.id, { unassigned: true }))).toBe(true);
    expect(await run((tx) => tickets.markRefundPending(tx, t.id, {}))).toBe(true);
    expect(await run((tx) => tickets.markRefundFailed(tx, t.id, {}))).toBe(true);
    expect(await run((tx) => tickets.retryRefund(tx, t.id, { type: 'ADMIN', id: 1 }, {}))).toBe(
      true,
    );
    expect(await run((tx) => tickets.markRefunded(tx, t.id, {}))).toBe(true);
    expect(await run((tx) => tickets.markRefunded(tx, t.id, {}))).toBe(false); // already final
    expect((await row(t.id)).status).toBe('REFUNDED');
  });

  it('two callers moving the same ticket at once: exactly one wins', async () => {
    const t = await ticket();
    const results = await Promise.all([
      run((tx) => tickets.markPaid(tx, t.id, {})),
      run((tx) => tickets.markPaid(tx, t.id, {})),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await events(t.id)).toEqual(['payment_confirmed']);
  });
});
