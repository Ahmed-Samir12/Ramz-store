import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { createApp } from '../../src/app.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

const ACTOR = 1;
const app = createApp();

const form = {
  fields: [
    {
      name: 'quantity',
      label: 'عدد النسخ',
      type: 'number',
      required: true,
      min: 1,
      max: 5,
    },
    {
      name: 'notes',
      label: 'ملاحظات',
      type: 'text',
      required: false,
      maxLength: 100,
    },
  ],
};

async function createBookingTree() {
  const category = await admin.createCategory(ACTOR, {
    slug: 'student',
    nameAr: 'الخدمات الطلابية',
    sortOrder: 0,
  });

  const group = await admin.createGroup(ACTOR, {
    categoryId: category.id,
    slug: 'exams',
    nameAr: 'الاختبارات',
    sortOrder: 0,
  });

  const service = await admin.createService(ACTOR, {
    serviceGroupId: group.id,
    slug: 'copy',
    nameAr: 'تصوير المستندات',
    descriptionAr: 'خدمة تصوير المستندات',
    pricingModel: 'PER_UNIT',
    priceHalalas: 150,
    priceUnitLabel: 'للنسخة',
    requiredDocsAr: [],
    formSchema: form,
    sortOrder: 0,
  });

  const branch = await admin.createBranch(ACTOR, {
    slug: 'riyadh-1',
    nameAr: 'فرع الرياض',
    addressAr: 'الرياض',
    workingHours: 'من 9 صباحاً إلى 5 مساءً',
  });

  return { category, group, service, branch };
}

async function createCsrfAgent() {
  const agent = request.agent(app);
  const response = await agent.get('/api/v1/csrf');

  return {
    agent,
    csrfToken: response.body.csrfToken,
  };
}

function bookingBody(branchId, overrides = {}) {
  return {
    serviceSlug: 'copy',
    branchId,
    fullName: 'عميل تجريبي',
    phone: '٠٥٠١٢٣٤٥٦٧',
    email: 'CUSTOMER@example.com',
    details: {
      quantity: '3',
      notes: 'ملاحظات',
    },
    ...overrides,
  };
}

integrationDescribe('booking flow', () => {
  beforeEach(resetDb);

  it('returns active service options and active branches', async () => {
    const { branch } = await createBookingTree();

    const response = await request(app).get('/api/v1/services/copy/booking-options');

    expect(response.status).toBe(200);
    expect(response.body.service.slug).toBe('copy');
    expect(response.body.service.formSchema).toEqual(form);
    expect(response.body.branches).toContainEqual(
      expect.objectContaining({
        id: branch.id,
        nameAr: 'فرع الرياض',
      }),
    );
  });

  it('creates one unpaid ticket with normalized phone, server pricing and field snapshots', async () => {
    const { branch } = await createBookingTree();
    const { agent, csrfToken } = await createCsrfAgent();

    const response = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', csrfToken)
      .send(bookingBody(branch.id));

    expect(response.status).toBe(201);
    expect(response.body.publicCode).toMatch(/^RZ-[A-Z2-9]{8}$/);

    const ticket = await prisma.ticket.findUnique({
      where: { publicCode: response.body.publicCode },
    });

    expect(ticket).toMatchObject({
      serviceNameSnapshot: 'تصوير المستندات',
      priceHalalas: 450,
      unitPriceHalalas: 150,
      quantity: 3,
      pricingModelSnapshot: 'PER_UNIT',
      branchId: branch.id,
      customerName: 'عميل تجريبي',
      customerPhone: '966501234567',
      customerEmail: 'customer@example.com',
      status: 'UNPAID',
    });

    expect(ticket.details).toMatchObject({
      fields: [
        {
          name: 'quantity',
          label: 'عدد النسخ',
          type: 'number',
          required: true,
        },
        {
          name: 'notes',
          label: 'ملاحظات',
          type: 'text',
          required: false,
        },
      ],
      values: {
        quantity: 3,
        notes: 'ملاحظات',
      },
    });

    const events = await prisma.ticketEvent.findMany({
      where: { ticketId: ticket.id },
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'ticket_created',
      actorType: 'CUSTOMER',
    });

    expect(JSON.stringify(events[0].data)).not.toContain('966501234567');
    expect(JSON.stringify(events[0].data)).not.toContain('customer@example.com');
  });

  it('rejects an inactive or non-existent branch', async () => {
    await createBookingTree();
    const { agent, csrfToken } = await createCsrfAgent();

    const response = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', csrfToken)
      .send(bookingBody(999_999));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prisma.ticket.count()).toBe(0);
  });

  it('rejects unknown dynamic fields', async () => {
    const { branch } = await createBookingTree();
    const { agent, csrfToken } = await createCsrfAgent();

    const response = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', csrfToken)
      .send(
        bookingBody(branch.id, {
          details: {
            quantity: '3',
            notes: '',
            unexpected: 'not allowed',
          },
        }),
      );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prisma.ticket.count()).toBe(0);
  });

  it('does not create a ticket when the honeypot is filled', async () => {
    const { branch } = await createBookingTree();
    const { agent, csrfToken } = await createCsrfAgent();

    const response = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', csrfToken)
      .send(bookingBody(branch.id, { website: 'bot-filled-this' }));

    expect(response.status).toBe(201);
    expect(response.body.publicCode).toMatch(/^RZ-/);
    expect(await prisma.ticket.count()).toBe(0);
  });

  it('limits unpaid tickets by normalized phone number', async () => {
    const { branch } = await createBookingTree();
    const { agent, csrfToken } = await createCsrfAgent();

    for (let index = 0; index < 5; index += 1) {
      const response = await agent
        .post('/api/v1/bookings')
        .set('X-CSRF-Token', csrfToken)
        .send(bookingBody(branch.id));

      expect(response.status).toBe(201);
    }

    const blocked = await agent
      .post('/api/v1/bookings')
      .set('X-CSRF-Token', csrfToken)
      .send(bookingBody(branch.id, { phone: '+966 50 123 4567' }));

    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('BOOKING_LIMIT_REACHED');
    expect(await prisma.ticket.count()).toBe(5);
  });

  it('hides a service when its group or category is inactive', async () => {
    const { category, group } = await createBookingTree();

    await admin.updateGroup(ACTOR, group.id, { active: false });

    const hiddenGroup = await request(app).get('/api/v1/services/copy/booking-options');

    expect(hiddenGroup.status).toBe(404);

    await admin.updateGroup(ACTOR, group.id, { active: true });
    await admin.updateCategory(ACTOR, category.id, { active: false });

    const hiddenCategory = await request(app).get('/api/v1/services/copy/booking-options');

    expect(hiddenCategory.status).toBe(404);
  });
});
