import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import * as repo from '../../src/modules/booking/booking.repository.js';
import { UNPAID_TTL_MINUTES } from '../../src/modules/booking/booking.policy.js';
import { expireUnpaidTickets } from '../../src/modules/booking/booking.service.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const MINUTE = 60 * 1000;
const ago = (minutes) => new Date(Date.now() - minutes * MINUTE);

let counter = 0;
let ctx;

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
  return { service, branch };
}

function ticket(data = {}) {
  counter += 1;
  return prisma.ticket.create({
    data: {
      publicCode: `RZ-TEST${String(counter).padStart(4, '0')}`,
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

const statusOf = async (id) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;

integrationDescribe('unpaid ticket expiry (T2.6)', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
  });

  it('cancels unpaid tickets older than the window and leaves younger ones alone', async () => {
    const old = await ticket({ createdAt: ago(UNPAID_TTL_MINUTES + 1) });
    const fresh = await ticket({ createdAt: ago(UNPAID_TTL_MINUTES - 1) });

    expect(await expireUnpaidTickets()).toBe(1);

    expect(await statusOf(old.id)).toBe('CANCELLED');
    expect(await statusOf(fresh.id)).toBe('UNPAID');
  });

  it('never touches a ticket that is not UNPAID, however old', async () => {
    const paid = await ticket({
      createdAt: ago(600),
      status: 'PAID_UNASSIGNED',
      paidAt: ago(500),
      dueAt: new Date(Date.now() + 60 * MINUTE),
    });
    const completed = await ticket({
      createdAt: ago(600),
      status: 'COMPLETED',
      paidAt: ago(500),
      dueAt: new Date(Date.now() + 60 * MINUTE),
      completedAt: ago(400),
      employeeId: null,
    });

    expect(await expireUnpaidTickets()).toBe(0);

    expect(await statusOf(paid.id)).toBe('PAID_UNASSIGNED');
    expect(await statusOf(completed.id)).toBe('COMPLETED');
    expect(await prisma.ticketEvent.count()).toBe(0);
  });

  it('writes exactly one ticket_expired event per cancelled ticket (actor SYSTEM)', async () => {
    const a = await ticket({ createdAt: ago(40) });
    const b = await ticket({ createdAt: ago(50) });

    await expireUnpaidTickets();
    await expireUnpaidTickets(); // a second run finds nothing and adds nothing

    const events = await prisma.ticketEvent.findMany({ orderBy: { ticketId: 'asc' } });
    expect(events.map((e) => e.ticketId)).toEqual([a.id, b.id]);
    for (const event of events) {
      expect(event.type).toBe('ticket_expired');
      expect(event.actorType).toBe('SYSTEM');
      expect(event.actorId).toBeNull();
    }
  });

  it('marks PENDING payments of the cancelled ticket FAILED and leaves other payments alone', async () => {
    const expired = await ticket({ createdAt: ago(40) });
    const fresh = await ticket({ createdAt: ago(1) });
    const pending = await prisma.payment.create({
      data: { ticketId: expired.id, amountHalalas: 500, status: 'PENDING' },
    });
    const freshPending = await prisma.payment.create({
      data: { ticketId: fresh.id, amountHalalas: 500, status: 'PENDING' },
    });

    await expireUnpaidTickets();

    expect((await prisma.payment.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe(
      'FAILED',
    );
    expect(
      (await prisma.payment.findUniqueOrThrow({ where: { id: freshPending.id } })).status,
    ).toBe('PENDING');
  });

  it('two sweepers at the same time cancel each ticket exactly once', async () => {
    for (let i = 0; i < 30; i += 1) await ticket({ createdAt: ago(40) });

    const counts = await Promise.all([
      expireUnpaidTickets(),
      expireUnpaidTickets(),
      expireUnpaidTickets(),
    ]);

    expect(counts.reduce((sum, n) => sum + n, 0)).toBe(30);
    expect(await prisma.ticketEvent.count()).toBe(30);
    expect(await prisma.ticket.count({ where: { status: 'CANCELLED' } })).toBe(30);
  });

  it('works through a backlog in batches', async () => {
    for (let i = 0; i < 5; i += 1) await ticket({ createdAt: ago(40) });
    const options = { windowMinutes: UNPAID_TTL_MINUTES, batchSize: 2 };

    expect(await repo.cancelExpiredUnpaid(options)).toBe(2);
    expect(await repo.cancelExpiredUnpaid(options)).toBe(2);
    expect(await repo.cancelExpiredUnpaid(options)).toBe(1);
    expect(await repo.cancelExpiredUnpaid(options)).toBe(0);
  });

  it('a ticket paid at the same moment is never cancelled (the first conditional update wins)', async () => {
    const t = await ticket({ createdAt: ago(40) });

    // Payment side (T3.4): "WHERE status = 'UNPAID'" inside a transaction that holds the row lock.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE tickets
        SET status = 'PAID_UNASSIGNED'::"TicketStatus", paid_at = now(), due_at = now() + interval '24 hours'
        WHERE id = ${t.id} AND status = 'UNPAID'::"TicketStatus"`;

      // The sweeper runs while the payment transaction is still open: SKIP LOCKED passes over the locked row.
      expect(
        await repo.cancelExpiredUnpaid({ windowMinutes: UNPAID_TTL_MINUTES, batchSize: 10 }),
      ).toBe(0);
    });

    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
  });
});
