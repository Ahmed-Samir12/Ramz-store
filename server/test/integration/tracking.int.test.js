import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const HOUR = 60 * 60 * 1000;
const CODE = 'RZ-ABCD2345';
const PHONE = '0501234567';
const STORED_PHONE = '966501234567';

// The ONLY keys the page may ever receive.
const ALLOWED_KEYS = [
  'branchName',
  'completedAt',
  'createdAt',
  'dueAt',
  'expiresAt',
  'paidAt',
  'publicCode',
  'serviceName',
  'status',
  'timedOutAt',
];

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
    nameAr: 'فرع الرياض',
    addressAr: 'عنوان',
    workingHours: '9-5',
  });
  const employee = await prisma.employee.create({
    data: {
      branchId: branch.id,
      email: 'staff-secret@example.com',
      fullName: 'موظف سري',
      passwordHash: 'x',
    },
  });
  return { service, branch, employee };
}

// Extra columns each status needs to satisfy the database CHECK constraints (tickets_*_has_*).
function extraFor(status) {
  const paid = { paidAt: new Date(Date.now() - 2 * HOUR), dueAt: new Date(Date.now() + 22 * HOUR) };
  const assigned = { ...paid, employeeId: ctx.employee.id, assignedAt: new Date() };

  return {
    UNPAID: {},
    PAID_UNASSIGNED: paid,
    ASSIGNED: assigned,
    IN_PROGRESS: { ...assigned, startedAt: new Date() },
    COMPLETED: { ...paid, completedAt: new Date() },
    TIMED_OUT: { ...paid, timedOutAt: new Date() },
    REFUND_PENDING: paid,
    REFUNDED: paid,
    REFUND_FAILED: paid,
    CANCELLED: {},
  }[status];
}

function createTicket(status, data = {}) {
  return prisma.ticket.create({
    data: {
      publicCode: CODE,
      serviceId: ctx.service.id,
      serviceNameSnapshot: 'تصوير',
      priceHalalas: 500,
      branchId: ctx.branch.id,
      customerName: 'اسم العميل السري',
      customerPhone: STORED_PHONE,
      customerEmail: 'customer-secret@example.com',
      details: { values: { notes: 'ملاحظة سرية' } },
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
      status,
      ...extraFor(status),
      ...data,
    },
  });
}

async function track(app, body, agent = request.agent(app)) {
  const { body: csrf } = await agent.get('/api/v1/csrf');

  return agent.post('/api/v1/track').set('X-CSRF-Token', csrf.csrfToken).send(body);
}

integrationDescribe('ticket tracking (T2.7)', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
  });

  const STATUSES = [
    'UNPAID',
    'PAID_UNASSIGNED',
    'ASSIGNED',
    'IN_PROGRESS',
    'COMPLETED',
    'TIMED_OUT',
    'REFUND_PENDING',
    'REFUNDED',
    'REFUND_FAILED',
    'CANCELLED',
  ];

  it.each(STATUSES)('works for a ticket in status %s', async (status) => {
    await createTicket(status);

    const res = await track(createApp(), { publicCode: CODE, phone: PHONE });

    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({
      publicCode: CODE,
      status,
      serviceName: 'تصوير',
      branchName: 'فرع الرياض',
    });
    expect(res.body.ticket.createdAt).toEqual(expect.any(String));
  });

  it('sends nothing but the allowed fields, and no personal data of the customer or the employee', async () => {
    await createTicket('ASSIGNED');

    const res = await track(createApp(), { publicCode: CODE, phone: PHONE });
    const text = JSON.stringify(res.body);

    expect(Object.keys(res.body)).toEqual(['ticket']);
    expect(Object.keys(res.body.ticket).sort()).toEqual(ALLOWED_KEYS);
    for (const secret of [
      'اسم العميل السري',
      'customer-secret@example.com',
      STORED_PHONE,
      PHONE,
      'ملاحظة سرية',
      'موظف سري',
      'staff-secret@example.com',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(res.headers['cache-control']).toMatch(/no-store/);
  });

  it('shows the cancellation time of an unpaid ticket only while it is unpaid', async () => {
    const created = new Date(Date.now() - 10 * 60 * 1000);
    await createTicket('UNPAID', { createdAt: created });

    const { body } = await track(createApp(), { publicCode: CODE, phone: PHONE });

    expect(new Date(body.ticket.expiresAt).getTime()).toBe(created.getTime() + 30 * 60 * 1000);

    await prisma.ticket.updateMany({ data: { status: 'CANCELLED' } });
    const after = await track(createApp(), { publicCode: CODE, phone: PHONE });
    expect(after.body.ticket.expiresAt).toBeNull();
  });

  it('finds the ticket with any usual phone format and a loosely typed code', async () => {
    await createTicket('PAID_UNASSIGNED');
    const app = createApp();

    for (const phone of [
      '0501234567',
      '501234567',
      '+966501234567',
      '00966501234567',
      '٠٥٠١٢٣٤٥٦٧',
    ]) {
      expect((await track(app, { publicCode: 'rz-abcd2345', phone })).status).toBe(200);
    }
  });

  it('a wrong phone, an unknown code and a different ticket give the same answer', async () => {
    await createTicket('PAID_UNASSIGNED');
    const app = createApp();

    const wrongPhone = await track(app, { publicCode: CODE, phone: '0507654321' });
    const unknownCode = await track(app, { publicCode: 'RZ-ZZZZ2222', phone: PHONE });

    expect(wrongPhone.status).toBe(404);
    expect(unknownCode.status).toBe(404);
    const strip = ({ error }) => ({ code: error.code, message: error.message });
    expect(strip(unknownCode.body)).toEqual(strip(wrongPhone.body));
    expect(wrongPhone.body.error.code).toBe('TICKET_NOT_FOUND');
  });

  it('works end to end: book a ticket, then track it with the code from the answer', async () => {
    const app = createApp();
    const agent = request.agent(app);
    const { body: csrf } = await agent.get('/api/v1/csrf');
    const booked = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', csrf.csrfToken)
      .set('Idempotency-Key', randomUUID())
      .send({
        serviceSlug: 'copy',
        branchId: ctx.branch.id,
        fullName: 'عميل',
        phone: '+966 50 123 4567',
        email: 'a@example.com',
        details: {},
      });
    expect(booked.status).toBe(201);

    const tracked = await track(app, { publicCode: booked.body.publicCode, phone: '0501234567' });

    expect(tracked.status).toBe(200);
    expect(tracked.body.ticket).toMatchObject({ status: 'UNPAID', serviceName: 'تصوير' });
  });

  it('the real app limits one IP to 10 failed lookups per window, and 11th is a 429', async () => {
    await createTicket('PAID_UNASSIGNED');
    const app = createApp();
    const agent = request.agent(app);
    const { body: csrf } = await agent.get('/api/v1/csrf');
    const post = (body) =>
      agent.post('/api/v1/track').set('X-CSRF-Token', csrf.csrfToken).send(body);

    for (let i = 0; i < 10; i += 1) {
      // Different unknown codes, so the per-code counter is not what stops us.
      const code = `RZ-ZZZZZZ2${'ABCDEFGHJK'[i]}`;
      expect((await post({ publicCode: code, phone: PHONE })).status).toBe(404);
    }

    const blocked = await post({ publicCode: CODE, phone: PHONE });
    expect(blocked.status).toBe(429);
  });
});
