import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as catalog from '../../src/modules/catalog-admin/catalog-admin.service.js';
import {
  createBranch,
  createCatalog,
  createPayment,
  createStaff,
  createTicket,
  PASSWORD,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

const { createApp } = await import('../../src/app.js');

// M7 statistics (T7.1–T7.4, ADR-045) through the real app, login, guards and Postgres. Nothing is mocked: the numbers
// below are computed BY HAND from the fixture, so a wrong FILTER, join or timezone shows up as a wrong number.
//
// The fixture lives in March 2025 (a past, fixed range, so the clock does not matter) and uses the custom range
// ?from=2025-03-01&to=2025-03-31, i.e. [2025-02-28T21:00Z, 2025-03-31T21:00Z) because Riyadh is UTC+3.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const app = createApp();

const at = (iso) => new Date(iso);
const MARCH = 'from=2025-03-01&to=2025-03-31';
const FEB = 'from=2025-02-01&to=2025-02-28';

let ctx;
let admin;
let empA;
let empB;

async function login(staff) {
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  return { staff, get: (path) => session.agent.get(`/api/v1${path}`) };
}

// A refund row (and, when `eventAt` is given, the ticket event the worker writes when a refund succeeds).
async function refund(
  payment,
  { status, amountHalalas, eventAt, eventType = 'refunded', createdAt },
) {
  const row = await prisma.refund.create({
    data: {
      paymentId: payment.id,
      amountHalalas,
      status,
      gatewayRefundId: status === 'SUCCEEDED' ? `rf_${payment.id}` : null,
      ...(createdAt ? { createdAt } : {}),
    },
  });
  if (eventAt) {
    await prisma.ticketEvent.create({
      data: {
        ticketId: payment.ticketId,
        type: eventType,
        actorType: 'SYSTEM',
        data: { refundId: row.id, paymentId: payment.id, amountHalalas },
        createdAt: eventAt,
      },
    });
  }
  return row;
}

async function buildFixture() {
  await resetDb();
  ctx = await createCatalog();
  const branch2 = await createBranch('b2');
  const category2 = await catalog.createCategory(1, { slug: 'c2', nameAr: 'تصنيف٢', sortOrder: 1 });
  const group2 = await catalog.createGroup(1, {
    categoryId: category2.id,
    slug: 'g2',
    nameAr: 'م٢',
    sortOrder: 0,
  });
  const service2 = await catalog.createService(1, {
    serviceGroupId: group2.id,
    slug: 'print',
    nameAr: 'طباعة',
    descriptionAr: 'وصف',
    pricingModel: 'FIXED',
    priceHalalas: 700,
    priceUnitLabel: null,
    requiredDocsAr: [],
    formSchema: { fields: [] },
    sortOrder: 0,
  });

  admin = await createStaff(ctx, { role: 'ADMIN' });
  empA = await createStaff(ctx);
  empB = await createStaff(ctx);
  await createStaff(ctx); // employee C: active, did nothing -> completion rate null

  const paid = async (over, amountHalalas) => {
    const t = await createTicket(ctx, over);
    const p = await createPayment(t.id, { amountHalalas, paidAt: over.paidAt });
    return { t, p };
  };

  // T1: completed by A. processing 2h (07:00 -> 09:00), customer wait 3h (06:00 -> 09:00).
  const t1 = await paid(
    {
      status: 'COMPLETED',
      employeeId: empA.id,
      paidAt: at('2025-03-10T06:00:00Z'),
      assignedAt: at('2025-03-10T06:10:00Z'),
      startedAt: at('2025-03-10T07:00:00Z'),
      completedAt: at('2025-03-10T09:00:00Z'),
    },
    500,
  );
  // T2: completed by A, other category. processing 30 min, wait 1h.
  const t2 = await paid(
    {
      status: 'COMPLETED',
      employeeId: empA.id,
      serviceId: service2.id,
      paidAt: at('2025-03-11T06:00:00Z'),
      startedAt: at('2025-03-11T06:30:00Z'),
      completedAt: at('2025-03-11T07:00:00Z'),
    },
    700,
  );
  // A duplicate charge on T2: stored as a FAILED payment, refunded (SUCCEEDED). Never collected -> never subtracted.
  const duplicate = await createPayment(t2.t.id, {
    amountHalalas: 700,
    status: 'FAILED',
    paidAt: null,
  });
  await refund(duplicate, {
    status: 'SUCCEEDED',
    amountHalalas: 700,
    eventAt: at('2025-03-12T06:00:00Z'),
    eventType: 'refund_succeeded',
  });
  // T3: timed out while B held it, branch 2.
  await paid(
    {
      status: 'TIMED_OUT',
      employeeId: empB.id,
      branchId: branch2.id,
      paidAt: at('2025-03-05T06:00:00Z'),
      timedOutAt: at('2025-03-06T06:00:00Z'),
    },
    300,
  );
  // T4: timed out (B), refunded: the refund SUCCEEDED and its event is dated 4 March.
  const t4 = await paid(
    {
      status: 'REFUNDED',
      employeeId: empB.id,
      paidAt: at('2025-03-02T06:00:00Z'),
      timedOutAt: at('2025-03-03T06:00:00Z'),
    },
    400,
  );
  await refund(t4.p, {
    status: 'SUCCEEDED',
    amountHalalas: 400,
    eventAt: at('2025-03-04T06:00:00Z'),
  });
  // T5: timed out unassigned, refund still PENDING: not refunded money.
  const t5 = await paid(
    {
      status: 'REFUND_PENDING',
      paidAt: at('2025-03-20T06:00:00Z'),
      timedOutAt: at('2025-03-21T06:00:00Z'),
    },
    250,
  );
  await refund(t5.p, { status: 'PENDING', amountHalalas: 250 });
  // T6: refund FAILED: not refunded money.
  const t6 = await paid(
    {
      status: 'REFUND_FAILED',
      paidAt: at('2025-03-22T06:00:00Z'),
      timedOutAt: at('2025-03-23T06:00:00Z'),
    },
    150,
  );
  await refund(t6.p, { status: 'FAILED', amountHalalas: 150 });
  // T7: paid 2025-02-28 21:30 UTC = 1 March 00:30 RIYADH: belongs to March, not February. Still waiting (open).
  await paid({ status: 'PAID_UNASSIGNED', paidAt: at('2025-02-28T21:30:00Z') }, 100);
  // T8: paid 2025-02-28 20:30 UTC = 28 February 23:30 Riyadh: February only. A holds it (open).
  await paid({ status: 'ASSIGNED', employeeId: empA.id, paidAt: at('2025-02-28T20:30:00Z') }, 900);
  // T10: in progress with A.
  await paid(
    { status: 'IN_PROGRESS', employeeId: empA.id, paidAt: at('2025-03-25T06:00:00Z') },
    200,
  );
  // T11: completed by B without a start time: no processing time, but a customer wait of 2h.
  await paid(
    {
      status: 'COMPLETED',
      employeeId: empB.id,
      paidAt: at('2025-03-15T06:00:00Z'),
      startedAt: null,
      completedAt: at('2025-03-15T08:00:00Z'),
    },
    600,
  );
  // T12: refunded 50 of 60, SUCCEEDED without an event: dated by refunds.created_at (fallback).
  const t12 = await paid(
    {
      status: 'REFUNDED',
      paidAt: at('2025-03-26T06:00:00Z'),
      timedOutAt: at('2025-03-27T06:00:00Z'),
    },
    60,
  );
  await refund(t12.p, {
    status: 'SUCCEEDED',
    amountHalalas: 50,
    createdAt: at('2025-03-28T06:00:00Z'),
  });
  // Money that was never taken: an unpaid ticket with a PENDING payment, and a FAILED payment.
  const unpaid = await createTicket(ctx, { status: 'UNPAID' });
  await createPayment(unpaid.id, { amountHalalas: 999, status: 'PENDING', paidAt: null });
  const unpaid2 = await createTicket(ctx, { status: 'UNPAID' });
  await createPayment(unpaid2.id, { amountHalalas: 888, status: 'FAILED', paidAt: null });
  // One customer email that failed for good.
  await prisma.emailOutbox.create({
    data: {
      kind: 'BOOKING_CONFIRMED',
      toEmail: 'secret-customer@example.com',
      ticketId: t1.t.id,
      templateData: {},
      status: 'FAILED',
    },
  });
}

// Strings that must never appear in a statistics answer.
const PRIVATE = [
  'عميل سري',
  '966501234567',
  'secret-customer',
  '@ramz.test',
  'passwordHash',
  '$argon2',
];
const expectNoPrivateData = (body) => {
  const text = JSON.stringify(body);
  for (const secret of PRIVATE) expect(text, secret).not.toContain(secret);
};

integrationDescribe('M7 statistics on a real database', () => {
  let asAdmin;
  let asA;
  let asB;

  beforeAll(async () => {
    await buildFixture();
    asAdmin = await login(admin);
    asA = await login(empA);
    asB = await login(empB);
  });

  describe('admin overview (T7.1, T7.3)', () => {
    it('counts tickets, money and durations exactly as defined', async () => {
      const res = await asAdmin.get(`/admin/statistics/overview?${MARCH}`);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.body.period).toEqual({
        key: 'custom',
        days: 31,
        from: '2025-02-28T21:00:00.000Z',
        to: '2025-03-31T21:00:00.000Z',
        timezone: 'Asia/Riyadh',
      });
      expect(res.body.kpis).toEqual({
        tickets: 10, // paid in March: T1-T7, T10-T12 (T8 is February, unpaid tickets never count)
        completed: 3, // T1, T2, T11
        timedOut: 5, // T3, T4, T5, T6, T12 (later refunds included)
        avgProcessingSeconds: 4500, // (7200 + 1800) / 2; T11 has no start time
        avgCustomerWaitSeconds: 7200, // (10800 + 3600 + 7200) / 3
        collectedHalalas: 3260, // PAID payments only; T8 (Feb), PENDING and FAILED payments excluded
        refundedHalalas: 450, // T4 400 + T12 50; PENDING, FAILED and the duplicate-charge refund excluded
        netHalalas: 2810,
      });
      expectNoPrivateData(res.body);
    });

    it('compares with the previous period of the same length', async () => {
      const res = await asAdmin.get(`/admin/statistics/overview?${MARCH}`);
      expect(res.body.previousPeriod).toEqual({
        from: '2025-01-28T21:00:00.000Z',
        to: '2025-02-28T21:00:00.000Z',
      });
      expect(res.body.previous).toMatchObject({
        tickets: 1,
        collectedHalalas: 900,
        refundedHalalas: 0,
      });
    });

    it('puts a 00:30 Riyadh payment in March and a 23:30 one in February (no overlap)', async () => {
      const feb = await asAdmin.get(`/admin/statistics/overview?${FEB}`);
      expect(feb.body.kpis).toMatchObject({ tickets: 1, collectedHalalas: 900 }); // T8 only
      const march = await asAdmin.get(`/admin/statistics/overview?${MARCH}`);
      expect(feb.body.kpis.tickets + march.body.kpis.tickets).toBe(11); // T7 counted once, in March
    });

    it('distributes by real status, with every status present', async () => {
      const res = await asAdmin.get(`/admin/statistics/overview?${MARCH}`);
      const byStatus = Object.fromEntries(res.body.byStatus.map((s) => [s.status, s.count]));
      expect(byStatus).toEqual({
        UNPAID: 0,
        PAID_UNASSIGNED: 1,
        ASSIGNED: 0,
        IN_PROGRESS: 1,
        COMPLETED: 3,
        TIMED_OUT: 1,
        REFUND_PENDING: 1,
        REFUNDED: 2,
        REFUND_FAILED: 1,
        CANCELLED: 0,
      });
    });

    it('reports the open snapshot and operational queues', async () => {
      const res = await asAdmin.get(`/admin/statistics/overview?${MARCH}`);
      expect(res.body.open).toMatchObject({ unassigned: 1, assigned: 1, inProgress: 1, total: 3 });
      expect(res.body.refundsQueue).toEqual({ pending: 1, pendingHalalas: 250, failed: 1 });
      expect(res.body.failedEmails).toBe(1);
    });
  });

  describe('admin trends', () => {
    it('daily buckets cover every Riyadh day with zeros and add up to the totals', async () => {
      const res = await asAdmin.get(`/admin/statistics/trends?${MARCH}&granularity=day`);
      expect(res.status).toBe(200);
      const { buckets } = res.body;
      expect(buckets).toHaveLength(31);
      expect(buckets[0].start).toBe('2025-03-01');
      expect(buckets[30].start).toBe('2025-03-31');
      const day = (d) => buckets.find((b) => b.start === d);
      expect(day('2025-03-01')).toMatchObject({ tickets: 1, collectedHalalas: 100 }); // T7, 00:30 Riyadh
      expect(day('2025-03-04')).toMatchObject({ refundedHalalas: 400 });
      expect(day('2025-03-12')).toMatchObject({ refundedHalalas: 0 }); // duplicate-charge refund excluded
      expect(day('2025-03-28')).toMatchObject({ refundedHalalas: 50 });
      expect(day('2025-03-07')).toEqual({
        start: '2025-03-07',
        tickets: 0,
        completed: 0,
        timedOut: 0,
        collectedHalalas: 0,
        refundedHalalas: 0,
      });
      const sum = (key) => buckets.reduce((n, b) => n + b[key], 0);
      expect(sum('tickets')).toBe(10);
      expect(sum('completed')).toBe(3);
      expect(sum('timedOut')).toBe(5);
      expect(sum('collectedHalalas')).toBe(3260);
      expect(sum('refundedHalalas')).toBe(450);
    });

    it('weeks start on Sunday and months on the 1st', async () => {
      const weeks = await asAdmin.get(`/admin/statistics/trends?${MARCH}&granularity=week`);
      expect(weeks.body.buckets.map((b) => b.start)).toEqual([
        '2025-02-23',
        '2025-03-02',
        '2025-03-09',
        '2025-03-16',
        '2025-03-23',
        '2025-03-30',
      ]);
      expect(weeks.body.buckets.reduce((n, b) => n + b.tickets, 0)).toBe(10);
      const months = await asAdmin.get(`/admin/statistics/trends?${MARCH}&granularity=month`);
      expect(months.body.buckets).toEqual([
        {
          start: '2025-03-01',
          tickets: 10,
          completed: 3,
          timedOut: 5,
          collectedHalalas: 3260,
          refundedHalalas: 450,
        },
      ]);
    });
  });

  describe('admin breakdowns', () => {
    it('counts by category and by branch', async () => {
      const res = await asAdmin.get(`/admin/statistics/breakdowns?${MARCH}`);
      expect(res.status).toBe(200);
      expect(res.body.byCategory.map(({ nameAr, tickets: n }) => [nameAr, n])).toEqual([
        ['ت', 9],
        ['تصنيف٢', 1],
      ]);
      const branches = Object.fromEntries(res.body.byBranch.map((b) => [b.nameAr, b]));
      expect(branches['فرع']).toMatchObject({
        tickets: 9,
        completed: 3,
        timedOut: 4,
        collectedHalalas: 2960,
      });
      expect(branches['فرع b2']).toMatchObject({
        tickets: 1,
        completed: 0,
        timedOut: 1,
        collectedHalalas: 300,
      });
      expectNoPrivateData(res.body);
    });
  });

  describe('employee performance (T7.4)', () => {
    it('credits finished work to the employee who held the ticket, with the completion rate', async () => {
      const res = await asAdmin.get(`/admin/statistics/employees?${MARCH}`);
      expect(res.status).toBe(200);
      const rows = Object.fromEntries(res.body.employees.map((e) => [e.id, e]));
      expect(rows[empA.id]).toMatchObject({
        openTickets: 2, // T8 assigned + T10 in progress (snapshot)
        capacity: 3,
        completed: 2,
        timedOut: 0,
        avgProcessingSeconds: 4500,
        completionRate: 1,
      });
      expect(rows[empB.id]).toMatchObject({
        openTickets: 0,
        completed: 1,
        timedOut: 2,
        avgProcessingSeconds: null, // T11 had no start time
      });
      expect(rows[empB.id].completionRate).toBeCloseTo(1 / 3);
      const idle = res.body.employees.find((e) => e.id !== empA.id && e.id !== empB.id);
      expect(idle).toMatchObject({ completed: 0, timedOut: 0, completionRate: null });
      expect(res.body.employees.some((e) => e.id === admin.id)).toBe(false); // admins have no queue
      for (const e of res.body.employees) expect(Object.keys(e)).not.toContain('email');
      expectNoPrivateData(res.body);
    });

    it('sorts by a whitelisted key, nulls last', async () => {
      const res = await asAdmin.get(
        `/admin/statistics/employees?${MARCH}&sort=completionRate&order=asc`,
      );
      const ids = res.body.employees.map((e) => e.id);
      expect(ids[0]).toBe(empB.id); // 0.33
      expect(ids[1]).toBe(empA.id); // 1
      expect(res.body.employees[2].completionRate).toBeNull();
    });
  });

  describe('employee statistics (T7.2): only the logged-in employee', () => {
    it('A and B each see their own numbers, never the other', async () => {
      // Now-relative tickets, so the default 30-day period includes them.
      await createTicket(ctx, { status: 'COMPLETED', employeeId: empA.id });
      await createTicket(ctx, { status: 'COMPLETED', employeeId: empA.id });
      await createTicket(ctx, { status: 'COMPLETED', employeeId: empB.id });

      const a = await asA.get('/staff/statistics/overview');
      const b = await asB.get('/staff/statistics/overview?period=7d');
      expect(a.status).toBe(200);
      expect(a.body).toMatchObject({
        completed: 2,
        timedOut: 0,
        open: { assigned: 1, inProgress: 1, total: 2 }, // T8, T10
        awaitingNotification: 4, // T1, T2 and the two new ones: completed, customer not told
      });
      expect(b.body).toMatchObject({ completed: 1, open: { total: 0 }, awaitingNotification: 2 });
      expect(b.body.period).toMatchObject({ key: '7d', days: 7, timezone: 'Asia/Riyadh' });
      expectNoPrivateData(a.body);

      const trend = await asA.get('/staff/statistics/trends?period=7d');
      expect(trend.body.buckets).toHaveLength(7);
      expect(trend.body.buckets.reduce((n, d) => n + d.completed, 0)).toBe(2);
    });

    it('refuses an employee id or any unknown key in the query', async () => {
      for (const q of [`employeeId=${empB.id}`, `staffId=${empB.id}`, 'period=30d&employeeId=1']) {
        const res = await asA.get(`/staff/statistics/overview?${q}`);
        expect(res.status, q).toBe(400);
      }
    });
  });

  describe('who may read statistics', () => {
    const adminPaths = [
      '/admin/statistics/overview',
      '/admin/statistics/trends',
      '/admin/statistics/breakdowns',
      '/admin/statistics/employees',
    ];
    const staffPaths = ['/staff/statistics/overview', '/staff/statistics/trends'];

    it('visitors get 401, employees 403 on admin, admins 403 on staff', async () => {
      for (const path of [...adminPaths, ...staffPaths]) {
        expect((await request(app).get(`/api/v1${path}`)).status, path).toBe(401);
      }
      for (const path of adminPaths) {
        const res = await asA.get(path);
        expect(res.status, path).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
      for (const path of staffPaths) expect((await asAdmin.get(path)).status, path).toBe(403);
    });

    it('an employee with a temporary password is refused', async () => {
      const temp = await createStaff(ctx, { mustChangePassword: true });
      const session = await loginAs(app, temp.email, PASSWORD);
      const res = await session.agent.get('/api/v1/staff/statistics/overview');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('statistics are read only: other methods do not exist', async () => {
      const res = await asAdmin.get('/admin/statistics/overview?period=30d');
      expect(res.status).toBe(200);
      const post = await request(app).post('/api/v1/admin/statistics/overview').send({});
      expect([401, 403, 404]).toContain(post.status);
    });
  });

  describe('query validation', () => {
    it('refuses bad periods, ranges, keys and sort columns with 400', async () => {
      const bad = [
        '/admin/statistics/overview?period=1y',
        '/admin/statistics/overview?from=2025-03-01',
        '/admin/statistics/overview?from=2025-03-31&to=2025-03-01',
        '/admin/statistics/overview?from=2025-02-30&to=2025-03-01',
        '/admin/statistics/overview?from=2025-03-01&to=2999-01-01',
        '/admin/statistics/overview?from=2023-01-01&to=2025-03-01',
        '/admin/statistics/overview?period=30d&from=2025-03-01&to=2025-03-31',
        '/admin/statistics/overview?branchId=1',
        '/admin/statistics/trends?period=30d&granularity=hour',
        '/admin/statistics/employees?sort=email',
        '/admin/statistics/employees?sort=completed;DROP TABLE tickets',
        '/admin/statistics/employees?order=sideways',
      ];
      for (const path of bad) {
        const res = await asAdmin.get(path);
        expect(res.status, path).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
      expect(await prisma.ticket.count()).toBeGreaterThan(0); // still there
    });

    it('accepts every preset', async () => {
      for (const period of ['7d', '30d', '90d']) {
        const res = await asAdmin.get(`/admin/statistics/overview?period=${period}`);
        expect(res.status).toBe(200);
        expect(res.body.period.key).toBe(period);
      }
    });
  });

  describe('an empty database', () => {
    it('answers zeros and nulls, never an error', async () => {
      await resetDb();
      ctx = await createCatalog();
      const freshAdmin = await createStaff(ctx, { role: 'ADMIN' });
      const fresh = await login(freshAdmin);
      const overview = await fresh.get('/admin/statistics/overview?period=7d');
      expect(overview.status).toBe(200);
      expect(overview.body.kpis).toEqual({
        tickets: 0,
        completed: 0,
        timedOut: 0,
        avgProcessingSeconds: null,
        avgCustomerWaitSeconds: null,
        collectedHalalas: 0,
        refundedHalalas: 0,
        netHalalas: 0,
      });
      const trends = await fresh.get('/admin/statistics/trends?period=7d');
      expect(trends.body.buckets).toHaveLength(7);
      expect(trends.body.buckets.every((b) => b.tickets === 0)).toBe(true);
      const employees = await fresh.get('/admin/statistics/employees?period=7d');
      expect(employees.body.employees).toEqual([]);
      const breakdowns = await fresh.get('/admin/statistics/breakdowns?period=7d');
      expect(breakdowns.body.byCategory).toEqual([
        { id: expect.any(Number), nameAr: 'ت', tickets: 0 },
      ]);
    });
  });
});
