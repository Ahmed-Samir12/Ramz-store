import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { resetDb } from '../helpers/db.js';

// The random ticket code is forced to collide: two attempts return a code that already exists, then a free one.
const codes = vi.hoisted(() => ({ queue: [] }));

vi.mock('../../src/modules/booking/ticket-code.js', () => ({
  generateTicketCode: () => codes.queue.shift() ?? 'RZ-FREEFREE',
}));

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ACTOR = 1;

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

async function book(branch, key = randomUUID()) {
  const agent = request.agent(createApp());
  const { body } = await agent.get('/api/v1/csrf');
  return agent
    .post('/api/v1/bookings')
    .set('X-CSRF-Token', body.csrfToken)
    .set('Idempotency-Key', key)
    .send({
      serviceSlug: 'copy',
      branchId: branch.id,
      fullName: 'عميل تجريبي',
      phone: '0501234567',
      email: 'a@example.com',
      details: {},
    });
}

integrationDescribe('ticket code collision', () => {
  beforeEach(async () => {
    await resetDb();
    codes.queue = [];
  });

  it('retries with a new code and creates the ticket', async () => {
    const { service, branch } = await tree();
    await prisma.ticket.create({
      data: {
        publicCode: 'RZ-TAKEN222',
        serviceId: service.id,
        serviceNameSnapshot: 'x',
        priceHalalas: 5,
        branchId: branch.id,
        customerName: 'n',
        customerPhone: 'p',
        customerEmail: 'e',
        details: {},
        pricingModelSnapshot: 'FIXED',
        unitPriceHalalas: 5,
        quantity: 1,
      },
    });
    codes.queue = ['RZ-TAKEN222', 'RZ-TAKEN222'];

    const response = await book(branch);

    expect(response.status).toBe(201);
    expect(response.body.publicCode).toBe('RZ-FREEFREE');
    expect(await prisma.ticket.count()).toBe(2);
    expect(await prisma.ticketEvent.count()).toBe(1);
  });

  it('gives up with a clean 503 after 5 collisions and saves nothing', async () => {
    const { service, branch } = await tree();
    await prisma.ticket.create({
      data: {
        publicCode: 'RZ-TAKEN222',
        serviceId: service.id,
        serviceNameSnapshot: 'x',
        priceHalalas: 5,
        branchId: branch.id,
        customerName: 'n',
        customerPhone: 'p',
        customerEmail: 'e',
        details: {},
        pricingModelSnapshot: 'FIXED',
        unitPriceHalalas: 5,
        quantity: 1,
      },
    });
    codes.queue = Array(5).fill('RZ-TAKEN222');

    const response = await book(branch);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('TICKET_CODE_UNAVAILABLE');
    expect(await prisma.ticket.count()).toBe(1);
  });
});
