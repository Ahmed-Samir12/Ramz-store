import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { MAX_UNPAID_PER_PHONE } from '../../src/modules/booking/booking.policy.js';
import { expireUnpaidTickets } from '../../src/modules/booking/booking.service.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ACTOR = 1;
const MINUTE = 60 * 1000;

async function tree() {
  const category = await admin.createCategory(ACTOR, { slug: 'c', nameAr: 'ت', sortOrder: 0 });
  const group = await admin.createGroup(ACTOR, {
    categoryId: category.id,
    slug: 'g',
    nameAr: 'م',
    sortOrder: 0,
  });
  const service = await admin.createService(ACTOR, {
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
  const branch = await admin.createBranch(ACTOR, {
    slug: 'b',
    nameAr: 'فرع',
    addressAr: 'عنوان',
    workingHours: '9-5',
  });
  return { service, branch };
}

// A new app (and agent) per call: the booking limiter is per app instance, so each call starts with a fresh count.
async function post(app, { branch, phone = '0501234567', key = randomUUID(), extra = {} }) {
  const agent = request.agent(app);
  const { body } = await agent.get('/api/v1/csrf');
  return agent
    .post('/api/v1/bookings')
    .set('X-CSRF-Token', body.csrfToken)
    .set('Idempotency-Key', key)
    .send({
      serviceSlug: 'copy',
      branchId: branch.id,
      fullName: 'عميل تجريبي',
      phone,
      email: 'a@example.com',
      details: {},
      ...extra,
    });
}

integrationDescribe('booking anti-abuse (T2.6)', () => {
  beforeEach(resetDb);

  it('honeypot: a filled hidden field is refused with a generic 400 and nothing is saved', async () => {
    const { branch } = await tree();

    const response = await post(createApp(), { branch, extra: { website: 'http://spam.example' } });

    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body)).not.toContain('spam.example');
    expect(await prisma.ticket.count()).toBe(0);
    expect(await prisma.ticketEvent.count()).toBe(0);
  });

  it('IP limiter: the 21st request in an hour is a 429', async () => {
    const { branch } = await tree();
    const app = createApp();
    const agent = request.agent(app);
    const { body } = await agent.get('/api/v1/csrf');

    // The limiter counts BEFORE the header check, so 20 cheap invalid requests use up the allowance.
    for (let i = 0; i < 20; i += 1) {
      const res = await agent.post('/api/v1/bookings').set('X-CSRF-Token', body.csrfToken).send({});
      expect(res.status).toBe(400);
    }

    const blocked = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', body.csrfToken)
      .set('Idempotency-Key', randomUUID())
      .send({ serviceSlug: 'copy', branchId: branch.id });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(await prisma.ticket.count()).toBe(0);
  });

  it('per-phone limit: the next booking is a 429 once the phone holds the maximum of unpaid tickets', async () => {
    const { branch } = await tree();

    for (let i = 0; i < MAX_UNPAID_PER_PHONE; i += 1) {
      expect((await post(createApp(), { branch })).status).toBe(201);
    }

    const blocked = await post(createApp(), { branch });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_UNPAID_TICKETS');
    expect(await prisma.ticket.count()).toBe(MAX_UNPAID_PER_PHONE);

    // A different phone is not affected.
    expect((await post(createApp(), { branch, phone: '0507654321' })).status).toBe(201);
  });

  it('per-phone limit: the same phone in another format counts as the same customer', async () => {
    const { branch } = await tree();

    for (let i = 0; i < MAX_UNPAID_PER_PHONE; i += 1) {
      await post(createApp(), { branch, phone: '0501234567' });
    }

    expect((await post(createApp(), { branch, phone: '+966501234567' })).status).toBe(429);
  });

  it('per-phone limit: a retry of an earlier booking still returns its ticket, even at the limit', async () => {
    const { branch } = await tree();
    const key = randomUUID();
    const first = await post(createApp(), { branch, key });
    for (let i = 1; i < MAX_UNPAID_PER_PHONE; i += 1) await post(createApp(), { branch });

    const retry = await post(createApp(), { branch, key });

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.publicCode).toBe(first.body.publicCode);
  });

  it('per-phone limit: only recent unpaid tickets count; cancelled and old ones do not', async () => {
    const { service, branch } = await tree();
    const base = {
      serviceId: service.id,
      serviceNameSnapshot: 'x',
      priceHalalas: 500,
      branchId: branch.id,
      customerName: 'n',
      customerPhone: '966501234567',
      customerEmail: 'e@example.com',
      details: {},
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
    };
    const old = new Date(Date.now() - 31 * MINUTE);

    // Five tickets that must NOT count: 3 cancelled, 2 unpaid but older than the window.
    for (let i = 0; i < 3; i += 1) {
      await prisma.ticket.create({
        data: { ...base, publicCode: `RZ-CANC000${i}`, status: 'CANCELLED' },
      });
    }
    for (let i = 0; i < 2; i += 1) {
      await prisma.ticket.create({
        data: { ...base, publicCode: `RZ-OLD0000${i}`, createdAt: old },
      });
    }

    expect((await post(createApp(), { branch })).status).toBe(201);
  });

  it('after the expiry job runs, the phone can book again', async () => {
    const { service, branch } = await tree();
    for (let i = 0; i < MAX_UNPAID_PER_PHONE; i += 1) {
      expect((await post(createApp(), { branch })).status).toBe(201);
    }
    expect((await post(createApp(), { branch })).status).toBe(429);

    // Pretend the tickets were created 31 minutes ago.
    await prisma.ticket.updateMany({
      where: { serviceId: service.id },
      data: { createdAt: new Date(Date.now() - 31 * MINUTE) },
    });
    expect(await expireUnpaidTickets()).toBe(MAX_UNPAID_PER_PHONE);

    expect((await post(createApp(), { branch })).status).toBe(201);
  });
});
