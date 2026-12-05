import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import {
  getBoard,
  heartbeat,
  setPreference,
} from '../../src/modules/availability/availability.service.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { assignPendingForBranch } from '../../src/modules/tickets/assignment.service.js';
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

function waiting(paidMinutesAgo = 5, over = {}) {
  seq += 1;
  const paidAt = new Date(Date.now() - paidMinutesAgo * MIN);
  return prisma.ticket.create({
    data: {
      publicCode: `RZ-AVL${String(seq).padStart(5, '0')}`,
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

const openFor = (employeeId) =>
  waiting(30, { status: 'ASSIGNED', employeeId, assignedAt: new Date(Date.now() - 29 * MIN) });
const row = (id) => prisma.employee.findUniqueOrThrow({ where: { id } });

integrationDescribe('presence and the availability board on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
  });

  it('a heartbeat stamps last_seen_at with the database clock and answers the presence', async () => {
    const e = await emp('a', { lastSeenAt: new Date(Date.now() - 10 * MIN) });
    const before = Date.now();

    const { presence } = await heartbeat(e.id);

    expect(presence).toEqual({ status: 'idle', pref: 'AVAILABLE', openTickets: 0, capacity: 3 });
    expect((await row(e.id)).lastSeenAt.getTime()).toBeGreaterThanOrEqual(before - 2000);
  });

  it('coming back online hands a waiting ticket to the employee', async () => {
    const e = await emp('a', { lastSeenAt: null });
    const t = await waiting();

    expect((await heartbeat(e.id)).assignmentRequested).toBe(true);

    await vi.waitFor(async () => {
      const ticket = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
      expect(ticket.status).toBe('ASSIGNED');
      expect(ticket.employeeId).toBe(e.id);
    });
  });

  it('a heartbeat of an employee who was already online, or is away, requests nothing', async () => {
    const online = await emp('online');
    const away = await emp('away', {
      availabilityPref: 'AWAY',
      lastSeenAt: new Date(Date.now() - 10 * MIN),
    });
    expect((await heartbeat(online.id)).assignmentRequested).toBe(false);
    expect((await heartbeat(away.id)).assignmentRequested).toBe(false);
  });

  it('switching to AVAILABLE requests assignment, to AWAY does not, and both mark the employee seen', async () => {
    const e = await emp('a', { lastSeenAt: new Date(Date.now() - 10 * MIN) });
    expect((await setPreference(e.id, 'AWAY')).presence.status).toBe('away');
    expect((await row(e.id)).availabilityPref).toBe('AWAY');
    expect((await setPreference(e.id, 'AWAY')).assignmentRequested).toBe(false);
    expect((await setPreference(e.id, 'AVAILABLE')).assignmentRequested).toBe(true);
  });

  it('refuses an inactive employee and an admin (401), and changes nothing', async () => {
    const off = await emp('off', { active: false });
    const boss = await prisma.employee.create({
      data: { email: 'boss@ramz.test', fullName: 'boss', passwordHash: 'x', role: 'ADMIN' },
    });
    await expect(heartbeat(off.id)).rejects.toMatchObject({ status: 401 });
    await expect(setPreference(boss.id, 'AWAY')).rejects.toMatchObject({ status: 401 });
    expect((await row(off.id)).lastSeenAt).not.toBeNull(); // untouched (still the creation value)
  });

  it('30 parallel heartbeats plus an assignment pass finish without a deadlock', async () => {
    const e = await emp('a');
    await waiting();
    const results = await Promise.all([
      assignPendingForBranch(ctx.branch.id),
      ...Array.from({ length: 30 }, () => heartbeat(e.id)),
    ]);
    expect(results).toHaveLength(31);
  }, 30_000);

  it('the board shows every status, hides inactive employees, and counts waiting tickets', async () => {
    const busy = await emp('busy');
    await openFor(busy.id);
    const full = await emp('full', { maxOpenTickets: 1 });
    await openFor(full.id);
    await emp('idle');
    await emp('away', { availabilityPref: 'AWAY' });
    await emp('offline', { lastSeenAt: new Date(Date.now() - 10 * MIN) });
    await emp('neverSeen', { lastSeenAt: null });
    await emp('inactive', { active: false });
    await waiting(5);
    await waiting(20);

    const { branches } = await getBoard();

    expect(branches).toHaveLength(1);
    const [branch] = branches;
    expect(branch).toMatchObject({ waiting: 2, waitingLong: 1 });
    expect(branch.counts).toEqual({ idle: 1, busy: 1, at_capacity: 1, away: 1, offline: 2 });
    const byName = Object.fromEntries(branch.employees.map((e) => [e.fullName, e]));
    expect(byName.inactive).toBeUndefined();
    expect(byName.busy).toMatchObject({ status: 'busy', openTickets: 1, capacity: 3 });
    expect(byName.neverSeen.lastSeenAgoSeconds).toBeNull();
    expect(byName.offline.lastSeenAgoSeconds).toBeGreaterThanOrEqual(600);
  });

  it('a branch with no staff and no tickets still appears, with zeros', async () => {
    const { branches } = await getBoard();
    expect(branches[0]).toMatchObject({ waiting: 0, waitingLong: 0, employees: [] });
  });
});
