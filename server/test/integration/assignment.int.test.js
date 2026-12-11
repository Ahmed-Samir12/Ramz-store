import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import * as employees from '../../src/modules/employees/employees.service.js';
import {
  assignNext,
  assignPendingForBranch,
} from '../../src/modules/tickets/assignment.service.js';
import { resetDb } from '../helpers/db.js';
import { WEEK_9_TO_5 } from '../helpers/hours.js';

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
  const mkBranch = (slug) =>
    admin.createBranch(1, { slug, nameAr: slug, addressAr: 'عنوان', weeklyHours: WEEK_9_TO_5 });
  return { service, branch: await mkBranch('b1'), otherBranch: await mkBranch('b2') };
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

// A paid ticket waiting for an employee. `paidMinutesAgo` sets the queue order.
function waiting(paidMinutesAgo = 5, over = {}) {
  seq += 1;
  const paidAt = new Date(Date.now() - paidMinutesAgo * MIN);
  return prisma.ticket.create({
    data: {
      publicCode: `RZ-ASN${String(seq).padStart(5, '0')}`,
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
      status: 'PAID_UNASSIGNED',
      paidAt,
      dueAt: new Date(paidAt.getTime() + 24 * HOUR),
      ...over,
    },
  });
}

function openFor(employeeId) {
  return waiting(30, {
    status: 'ASSIGNED',
    employeeId,
    assignedAt: new Date(Date.now() - 29 * MIN),
  });
}

const ownerOf = async (id) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).employeeId;
const statusOf = async (id) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;
const openCount = (employeeId) =>
  prisma.ticket.count({ where: { employeeId, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } } });

integrationDescribe('assignment (T4.4) on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
  });

  it('serves the oldest ticket first, to the least loaded, then the longest idle', async () => {
    const busy = await emp('busy');
    await openFor(busy.id); // 1 open ticket, never assigned by the system
    const recent = await emp('recent', { lastAssignedAt: new Date(Date.now() - 1 * MIN) });
    const longIdle = await emp('longIdle', { lastAssignedAt: new Date(Date.now() - 60 * MIN) });
    const [t1, t2, t3] = [await waiting(30), await waiting(20), await waiting(10)];

    await assignPendingForBranch(ctx.branch.id);

    expect(await ownerOf(t1.id)).toBe(longIdle.id);
    expect(await ownerOf(t2.id)).toBe(recent.id);
    expect(await ownerOf(t3.id)).toBe(busy.id); // all have 1 open now; busy was never assigned (NULLS FIRST)
  });

  it('skips away, inactive, offline, other-branch, admin and full employees', async () => {
    await emp('away', { availabilityPref: 'AWAY' });
    await emp('inactive', { active: false });
    await emp('offline', { lastSeenAt: new Date(Date.now() - 10 * MIN) });
    await emp('neverSeen', { lastSeenAt: null });
    await emp('elsewhere', { branchId: ctx.otherBranch.id });
    await emp('boss', { role: 'ADMIN', branchId: null });
    const full = await emp('full', { maxOpenTickets: 1 });
    await openFor(full.id);
    const ok = await emp('ok');
    const t = await waiting();

    expect((await assignNext(ctx.branch.id)).employeeId).toBe(ok.id);
    expect(await ownerOf(t.id)).toBe(ok.id);
  });

  it('leaves the ticket waiting when nobody is available, and assigns it when someone appears', async () => {
    const t = await waiting();
    expect(await assignNext(ctx.branch.id)).toEqual({ assigned: false, reason: 'no_candidate' });
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');

    const late = await emp('late');
    expect((await assignNext(ctx.branch.id)).employeeId).toBe(late.id);
  });

  it('never assigns a ticket whose deadline has passed (the sweeper owns it)', async () => {
    await emp('ok');
    const old = await waiting(26 * 60, { dueAt: new Date(Date.now() - HOUR) });
    expect(await assignNext(ctx.branch.id)).toEqual({ assigned: false, reason: 'no_ticket' });
    expect(await statusOf(old.id)).toBe('PAID_UNASSIGNED');
  });

  it('never assigns in an inactive branch, and a ticket of another branch is not touched', async () => {
    await emp('ok');
    await waiting();
    await prisma.branch.update({ where: { id: ctx.branch.id }, data: { active: false } });
    expect(await assignNext(ctx.branch.id)).toEqual({ assigned: false, reason: 'branch_inactive' });
    expect(await assignNext(ctx.otherBranch.id)).toEqual({ assigned: false, reason: 'no_ticket' });
  });

  it('records the event with the open count, and moves the fairness timestamp', async () => {
    const e = await emp('ok');
    const t = await waiting();
    const before = Date.now();
    await assignNext(ctx.branch.id);

    const event = await prisma.ticketEvent.findFirstOrThrow({
      where: { ticketId: t.id, type: 'assigned' },
    });
    expect(event.actorId).toBe(e.id);
    expect(event.data).toEqual({ openCountBefore: 0 });
    const row = await prisma.employee.findUniqueOrThrow({ where: { id: e.id } });
    expect(row.lastAssignedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(
      (await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).assignedAt,
    ).toBeInstanceOf(Date);
  });

  it('20 paid tickets, 3 employees, 5 simultaneous triggers: exactly capacity, never more', async () => {
    const staff = [await emp('a'), await emp('b'), await emp('c')]; // capacity 3 each = 9
    const created = [];
    for (let i = 0; i < 20; i += 1) created.push(await waiting(60 - i));

    await Promise.all(Array.from({ length: 5 }, () => assignPendingForBranch(ctx.branch.id)));

    for (const e of staff) expect(await openCount(e.id)).toBe(3);
    expect(await prisma.ticket.count({ where: { status: 'PAID_UNASSIGNED' } })).toBe(11);
    expect(await prisma.ticketEvent.count({ where: { type: 'assigned' } })).toBe(9);
    const served = await prisma.ticket.findMany({
      where: { status: 'ASSIGNED' },
      select: { id: true },
    });
    expect(new Set(served.map((t) => t.id))).toEqual(new Set(created.slice(0, 9).map((t) => t.id)));
  });

  it('assignment racing a deactivation never leaves an inactive employee with open tickets', async () => {
    for (let round = 0; round < 10; round += 1) {
      await resetDb();
      ctx = await setup();
      const solo = await emp('solo');
      await waiting();

      const [, deactivation] = await Promise.all([
        assignPendingForBranch(ctx.branch.id),
        employees.deactivateEmployee(1, solo.id).then(
          () => 'deactivated',
          (err) => err,
        ),
      ]);

      const row = await prisma.employee.findUniqueOrThrow({ where: { id: solo.id } });
      const open = await openCount(solo.id);
      expect(row.active === false && open > 0, `round ${round}`).toBe(false);
      if (deactivation !== 'deactivated') {
        expect(deactivation).toMatchObject({ code: 'EMPLOYEE_HAS_OPEN_TICKETS' }); // assignment won
        expect(open).toBe(1);
      }
    }
  }, 60_000);
});
