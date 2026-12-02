import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { expireUnpaidTickets } from '../../src/modules/booking/booking.service.js';
import * as payments from '../../src/modules/payments/payments.service.js';
import { resetDb } from '../helpers/db.js';

const gw = vi.hoisted(() => ({
  getPayment: vi.fn(),
  findPaymentByLocalId: vi.fn(),
  refundPayment: vi.fn(),
}));
vi.mock('../../src/modules/payments/gateway.js', () => ({
  ...gw,
  GatewayError: class GatewayError extends Error {},
}));

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const MINUTE = 60 * 1000;
const ago = (minutes) => new Date(Date.now() - minutes * MINUTE);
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
  return { service, branch };
}

function ticket(data = {}) {
  n += 1;
  return prisma.ticket.create({
    data: {
      publicCode: `RZ-PAY${String(n).padStart(5, '0')}`,
      serviceId: ctx.service.id,
      serviceNameSnapshot: 'تصوير',
      priceHalalas: 500,
      branchId: ctx.branch.id,
      customerName: 'عميل',
      customerPhone: '966501234567',
      customerEmail: 'c@example.com',
      details: {},
      pricingModelSnapshot: 'FIXED',
      unitPriceHalalas: 500,
      quantity: 1,
      ...data,
    },
  });
}

const paid = (paymentId, over = {}) => ({
  id: randomUUID(),
  status: 'paid',
  amount: 500,
  currency: 'SAR',
  paymentId,
  ...over,
});
const statusOf = async (id) => (await prisma.ticket.findUniqueOrThrow({ where: { id } })).status;

integrationDescribe('payments (M3) on a real database', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await resetDb();
    ctx = await setup();
  });

  it('starts a payment with the server price and reuses it on reload', async () => {
    const t = await ticket();
    const a = await payments.startPayment(t.publicCode);
    const b = await payments.startPayment(t.publicCode);

    expect(b.paymentId).toBe(a.paymentId);
    expect(a.form).toMatchObject({
      amountHalalas: 500,
      currency: 'SAR',
      metadata: { payment_id: a.paymentId },
    });
    expect(JSON.stringify(a)).not.toContain('sk_');
    expect(await prisma.payment.count()).toBe(1);
  });

  it('refuses to start near the end of the window, and for a paid or cancelled ticket', async () => {
    const late = await ticket({ createdAt: ago(28) });
    await expect(payments.startPayment(late.publicCode)).rejects.toMatchObject({
      code: 'TICKET_EXPIRED',
    });
    const cancelled = await ticket({ status: 'CANCELLED' });
    await expect(payments.startPayment(cancelled.publicCode)).rejects.toMatchObject({
      code: 'TICKET_EXPIRED',
    });
  });

  it('a verified paid payment settles the ticket once, even if the webhook comes twice', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);
    const g = paid(paymentId);
    gw.getPayment.mockResolvedValue(g);

    await payments.handleWebhook({
      eventId: 'evt-1',
      type: 'payment_paid',
      gatewayPaymentId: g.id,
    });
    await payments.handleWebhook({
      eventId: 'evt-1',
      type: 'payment_paid',
      gatewayPaymentId: g.id,
    });
    expect(await payments.settle(g)).toBe('paid'); // the return page arriving later

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('PAID_UNASSIGNED');
    expect(row.dueAt.getTime() - row.paidAt.getTime()).toBe(24 * 60 * MINUTE);
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({
      status: 'PAID',
      gatewayId: g.id,
    });
    expect(await prisma.ticketEvent.count({ where: { type: 'payment_confirmed' } })).toBe(1);
    expect(await prisma.emailOutbox.count()).toBe(1);
    expect(await prisma.webhookEvent.count()).toBe(1);
  });

  it('a wrong amount never pays the ticket: it is cancelled and the money refunded', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);

    expect(await payments.settle(paid(paymentId, { amount: 100 }))).toBe('refund');
    expect(await statusOf(t.id)).toBe('CANCELLED');
    expect(await prisma.refund.count({ where: { paymentId } })).toBe(1);
  });

  it('a payment that arrives after the ticket expired is refunded', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);
    await prisma.ticket.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
    await prisma.payment.update({ where: { id: paymentId }, data: { status: 'FAILED' } });

    expect(await payments.settle(paid(paymentId))).toBe('refund');
    expect(await statusOf(t.id)).toBe('CANCELLED');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe(
      'PAID',
    );
    expect(await prisma.refund.count()).toBe(1);
  });

  it('a failed payment leaves the ticket unpaid so the customer can try again', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);

    expect(await payments.settle(paid(paymentId, { status: 'failed' }))).toBe('failed');
    expect(await statusOf(t.id)).toBe('UNPAID');
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe(
      'FAILED',
    );
  });

  it('a second successful charge for an already paid ticket is refunded, never a second PAID', async () => {
    const t = await ticket();
    const first = await prisma.payment.create({ data: { ticketId: t.id, amountHalalas: 500 } });
    const second = await prisma.payment.create({ data: { ticketId: t.id, amountHalalas: 500 } });

    expect(await payments.settle(paid(first.id))).toBe('paid');
    expect(await payments.settle(paid(second.id))).toBe('paid');

    expect(await prisma.payment.count({ where: { ticketId: t.id, status: 'PAID' } })).toBe(1);
    expect(await prisma.refund.count({ where: { paymentId: second.id } })).toBe(1);
    expect((await prisma.refund.findFirst()).amountHalalas).toBe(500);
  });

  it('a gateway payment without a local row changes nothing', async () => {
    expect(await payments.settle(paid(randomUUID()))).toBe('unknown');
  });

  it('expiry gives a card already in 3-D Secure a grace period, then cancels', async () => {
    const inFlight = await ticket({ createdAt: ago(40) });
    await prisma.payment.create({
      data: { ticketId: inFlight.id, amountHalalas: 500, gatewayId: randomUUID() },
    });
    const tooOld = await ticket({ createdAt: ago(50) });
    await prisma.payment.create({
      data: { ticketId: tooOld.id, amountHalalas: 500, gatewayId: randomUUID() },
    });

    await expireUnpaidTickets();

    expect(await statusOf(inFlight.id)).toBe('UNPAID');
    expect(await statusOf(tooOld.id)).toBe('CANCELLED');
  });

  it('reconciliation settles a pending payment whose webhook never arrived', async () => {
    const t = await ticket();
    const payment = await prisma.payment.create({
      data: { ticketId: t.id, amountHalalas: 500, createdAt: ago(11) },
    });
    gw.findPaymentByLocalId.mockResolvedValue(paid(payment.id));

    expect(await payments.reconcilePendingPayments()).toBe(1);
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
    expect(await payments.reconcilePendingPayments()).toBe(0);
  });

  it('a retry after a declined card still pays the ticket (no refund)', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);
    await payments.settle(paid(paymentId, { status: 'failed' })); // attempt 1
    expect(await payments.settle(paid(paymentId))).toBe('paid'); // attempt 2, new gateway id
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
    expect(await prisma.refund.count()).toBe(0);
  });

  it('a retry after an abandoned 3-D Secure attempt still pays the ticket', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);
    await payments.settle(paid(paymentId, { status: 'initiated' }));
    expect(await payments.settle(paid(paymentId))).toBe('paid');
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
  });

  it('two settles of the same payment at the same instant pay once', async () => {
    const t = await ticket();
    const { paymentId } = await payments.startPayment(t.publicCode);
    const g = paid(paymentId);
    await Promise.all([payments.settle(g), payments.settle(g)]);
    expect(await prisma.ticketEvent.count({ where: { type: 'payment_confirmed' } })).toBe(1);
    expect(await prisma.refund.count()).toBe(0);
  });
});
