import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { resetDb } from '../helpers/db.js';

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

async function createFixture() {
  const category = await prisma.category.create({
    data: {
      slug: 'student',
      nameAr: 'الخدمات الطلابية',
    },
  });

  const serviceGroup = await prisma.serviceGroup.create({
    data: {
      categoryId: category.id,
      slug: 'student-test-group',
      nameAr: 'مجموعة اختبار',
    },
  });

  const service = await prisma.service.create({
    data: {
      serviceGroupId: serviceGroup.id,
      slug: 'test-service',
      nameAr: 'خدمة اختبار',
      descriptionAr: 'خدمة للاختبار',
      pricingModel: 'FIXED',
      priceHalalas: 10000,
      requiredDocsAr: [],
      formSchema: { fields: [] },
    },
  });

  const branch = await prisma.branch.create({
    data: {
      nameAr: 'فرع الاختبار',
      slug: 'test-branch',
      addressAr: 'عنوان الاختبار',
      workingHours: '09:00 - 17:00',
    },
  });

  return { service, branch };
}

async function createTicket(overrides = {}, fixture = null) {
  const { service, branch } = fixture ?? (await createFixture());

  return prisma.ticket.create({
    data: {
      publicCode: 'RZ-TEST001',
      serviceId: service.id,
      serviceNameSnapshot: service.nameAr,
      priceHalalas: service.priceHalalas,
      pricingModelSnapshot: service.pricingModel,
      unitPriceHalalas: service.priceHalalas,
      quantity: 1,
      branchId: branch.id,
      customerName: 'Test Customer',
      customerPhone: '+966500000000',
      customerEmail: 'customer@example.test',
      details: {},
      ...overrides,
    },
  });
}

integrationDescribe('workflow database constraints', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('creates a ticket with customer snapshots', async () => {
    const ticket = await createTicket();

    expect(ticket.customerName).toBe('Test Customer');
    expect(ticket.customerPhone).toBe('+966500000000');
    expect(ticket.customerEmail).toBe('customer@example.test');
  });

  it('rejects negative ticket prices', async () => {
    await expect(
      createTicket({
        publicCode: 'RZ-NEGATIVE',
        priceHalalas: -100,
      }),
    ).rejects.toThrow();
  });

  it('rejects paid tickets without payment timestamps', async () => {
    await expect(
      createTicket({
        publicCode: 'RZ-NODEADLINE',
        status: 'PAID_UNASSIGNED',
      }),
    ).rejects.toThrow();
  });

  it('rejects assigned tickets without an employee', async () => {
    await expect(
      createTicket({
        publicCode: 'RZ-NOEMPLOYEE',
        status: 'ASSIGNED',
        paidAt: new Date(),
        dueAt: new Date(Date.now() + 86400000),
      }),
    ).rejects.toThrow();
  });

  it('enforces unique ticket public codes', async () => {
    const fixture = await createFixture();

    await createTicket({}, fixture);

    await expect(createTicket({}, fixture)).rejects.toThrow();
  });

  it('rejects payments with non-positive amounts', async () => {
    const ticket = await createTicket();

    await expect(
      prisma.payment.create({
        data: {
          ticketId: ticket.id,
          amountHalalas: 0,
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects duplicate gateway payment IDs', async () => {
    const ticket = await createTicket();

    await prisma.payment.create({
      data: {
        ticketId: ticket.id,
        amountHalalas: 10000,
        gatewayId: 'gateway-payment-001',
      },
    });

    await expect(
      prisma.payment.create({
        data: {
          ticketId: ticket.id,
          amountHalalas: 10000,
          gatewayId: 'gateway-payment-001',
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects duplicate successful payments for one ticket', async () => {
    const ticket = await createTicket();

    await prisma.payment.create({
      data: {
        ticketId: ticket.id,
        amountHalalas: 10000,
        status: 'PAID',
        paidAt: new Date(),
        gatewayId: 'gateway-payment-002',
      },
    });

    await expect(
      prisma.payment.create({
        data: {
          ticketId: ticket.id,
          amountHalalas: 10000,
          status: 'PAID',
          paidAt: new Date(),
          gatewayId: 'gateway-payment-003',
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects duplicate webhook events from the same provider', async () => {
    const event = {
      provider: 'MOYASAR',
      eventId: 'event-001',
      type: 'payment_paid',
    };

    await prisma.webhookEvent.create({ data: event });

    await expect(prisma.webhookEvent.create({ data: event })).rejects.toThrow();
  });

  it('allows only one refund record per payment', async () => {
    const ticket = await createTicket();

    const payment = await prisma.payment.create({
      data: {
        ticketId: ticket.id,
        amountHalalas: 10000,
      },
    });

    await prisma.refund.create({
      data: { paymentId: payment.id },
    });

    await expect(
      prisma.refund.create({
        data: { paymentId: payment.id },
      }),
    ).rejects.toThrow();
  });
});
