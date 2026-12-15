import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config.js';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { expireUnpaidTickets } from '../../src/modules/booking/booking.service.js';
import * as payments from '../../src/modules/payments/payments.service.js';
import { GatewayError } from '../../src/modules/payments/gateway.js'; // the mocked class
import { lockBranchAssignment } from '../../src/modules/tickets/assignment.repository.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import { resetDb } from '../helpers/db.js';

const gw = vi.hoisted(() => ({
  getPayment: vi.fn(),
  createIntent: vi.fn(),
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
    gw.createIntent.mockImplementation(async () => ({
      id: randomUUID(),
      clientSecret: 'pi_secret_test',
    }));
  });

  it('the pay page is a read: it shows the price and creates no payment row', async () => {
    const t = await ticket();
    const a = await payments.startPayment(t.publicCode);
    expect(a.form).toMatchObject({ amountHalalas: 500, currency: 'SAR' });
    // ADR-064: the methods are the server's settings (config.test.js checks the default is cards only). Compared with
    // the configured values, so a developer's MOYASAR_METHODS in server/.env cannot break this test.
    expect(a.form).toMatchObject({
      methods: config.moyasar.methods,
      supportedNetworks: ['mada', 'visa', 'mastercard'],
      applePay: config.moyasar.methods.includes('applepay')
        ? { label: config.moyasar.applePayLabel, country: 'SA' }
        : null,
    });
    expect(JSON.stringify(a)).not.toContain('sk_');
    expect(await prisma.payment.count()).toBe(0);
    expect(gw.createIntent).not.toHaveBeenCalled();
  });

  it('an intent takes the price from the database and binds our payment id in the description', async () => {
    const t = await ticket();
    const out = await payments.createPaymentIntent(t.publicCode);

    const call = gw.createIntent.mock.calls[0][0];
    expect(call).toMatchObject({ amountHalalas: 500, currency: 'SAR' });
    expect(call.description).toContain(out.paymentId);
    expect(call.callbackUrl).toContain(`/pay/${t.publicCode}/return`);
    expect(out.clientSecret).toMatch(/^pi_secret_/);
    const row = await prisma.payment.findUniqueOrThrow({ where: { id: out.paymentId } });
    expect(row).toMatchObject({
      amountHalalas: 500,
      status: 'PENDING',
      gatewayIntentId: out.intentId,
    });
    expect(JSON.stringify(row)).not.toContain('pi_secret_'); // the secret is never stored
  });

  it('a gateway failure fails the attempt and answers 503', async () => {
    const t = await ticket();
    gw.createIntent.mockRejectedValue(new GatewayError(500));
    await expect(payments.createPaymentIntent(t.publicCode)).rejects.toMatchObject({
      status: 503,
      code: 'PAYMENT_GATEWAY_UNAVAILABLE',
    });
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('FAILED');
  });

  it('caps the attempts per ticket', async () => {
    const t = await ticket();
    for (let i = 0; i < 5; i += 1) await payments.createPaymentIntent(t.publicCode);
    await expect(payments.createPaymentIntent(t.publicCode)).rejects.toMatchObject({
      code: 'TOO_MANY_PAYMENT_ATTEMPTS',
    });
  });

  it('refuses to start near the end of the window, and for a paid or cancelled ticket', async () => {
    const late = await ticket({ createdAt: ago(28) });
    await expect(payments.createPaymentIntent(late.publicCode)).rejects.toMatchObject({
      code: 'TICKET_EXPIRED',
    });
    const cancelled = await ticket({ status: 'CANCELLED' });
    await expect(payments.createPaymentIntent(cancelled.publicCode)).rejects.toMatchObject({
      code: 'TICKET_EXPIRED',
    });
  });

  it('a verified paid payment settles the ticket once, even if the webhook comes twice', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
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
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);

    expect(await payments.settle(paid(paymentId, { amount: 100 }))).toBe('refund');
    expect(await statusOf(t.id)).toBe('CANCELLED');
    expect(await prisma.refund.count({ where: { paymentId } })).toBe(1);
  });

  it('a payment that arrives after the ticket expired is refunded', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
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
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);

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
    const stale = await prisma.payment.create({
      data: { ticketId: tooOld.id, amountHalalas: 500, gatewayId: randomUUID() },
    });
    // Past the grace Moyasar is asked first (B4, ADR-038); it still shows the payment as initiated.
    gw.getPayment
      .mockReset()
      .mockResolvedValue(paid(stale.id, { id: stale.gatewayId, status: 'initiated' }));

    await expireUnpaidTickets();

    expect(gw.getPayment).toHaveBeenCalledTimes(1);
    expect(gw.getPayment).toHaveBeenCalledWith(stale.gatewayId);
    expect(await statusOf(inFlight.id)).toBe('UNPAID');
    expect(await statusOf(tooOld.id)).toBe('CANCELLED');
  });

  it('reconciliation settles a pending payment whose webhook never arrived', async () => {
    const t = await ticket();
    const gatewayId = randomUUID();
    const payment = await prisma.payment.create({
      data: { ticketId: t.id, amountHalalas: 500, gatewayId, createdAt: ago(11) },
    });
    gw.getPayment.mockResolvedValue(paid(payment.id, { id: gatewayId }));

    expect(await payments.reconcilePendingPayments()).toBe(1);
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
    expect(await payments.reconcilePendingPayments()).toBe(0);
  });

  it('a webhook delivered while the payment was still initiated does not block its retry', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
    const g = paid(paymentId);
    gw.getPayment.mockResolvedValueOnce({ ...g, status: 'initiated' });
    await payments.handleWebhook({
      eventId: 'evt-9',
      type: 'payment_paid',
      gatewayPaymentId: g.id,
    });
    expect(await statusOf(t.id)).toBe('UNPAID');

    gw.getPayment.mockResolvedValue(g);
    await payments.handleWebhook({
      eventId: 'evt-9',
      type: 'payment_paid',
      gatewayPaymentId: g.id,
    }); // Moyasar retry
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
  });

  it('a retry after a declined card still pays the ticket (no refund)', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
    await payments.settle(paid(paymentId, { status: 'failed' })); // attempt 1
    expect(await payments.settle(paid(paymentId))).toBe('paid'); // attempt 2, new gateway id
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
    expect(await prisma.refund.count()).toBe(0);
  });

  it('a retry after an abandoned 3-D Secure attempt still pays the ticket', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
    await payments.settle(paid(paymentId, { status: 'initiated' }));
    expect(await payments.settle(paid(paymentId))).toBe('paid');
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
  });

  it('two settles of the same payment at the same instant pay once', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
    const g = paid(paymentId);
    await Promise.all([payments.settle(g), payments.settle(g)]);
    expect(await prisma.ticketEvent.count({ where: { type: 'payment_confirmed' } })).toBe(1);
    expect(await prisma.refund.count()).toBe(0);
  });

  it('gateway outages do not use up the attempts', async () => {
    const t = await ticket();
    gw.createIntent.mockRejectedValue(new GatewayError(500));
    for (let i = 0; i < 6; i += 1) {
      await expect(payments.createPaymentIntent(t.publicCode)).rejects.toMatchObject({
        status: 503,
      });
    }
    gw.createIntent.mockResolvedValue({ id: randomUUID(), clientSecret: 'pi_secret_x' });
    await expect(payments.createPaymentIntent(t.publicCode)).resolves.toBeTruthy();
  });

  it('a confirmed payment hands the ticket to an online employee of the branch', async () => {
    const employee = await prisma.employee.create({
      data: {
        email: 'sara@ramz.test',
        fullName: 'سارة',
        passwordHash: 'x',
        role: 'EMPLOYEE',
        branchId: ctx.branch.id,
        lastSeenAt: new Date(),
      },
    });
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);

    expect(await payments.settle(paid(paymentId))).toBe('paid');
    await idle(); // assignment runs after settle returns (review S8)

    const row = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('ASSIGNED');
    expect(row.employeeId).toBe(employee.id);
  });

  it('settle does not wait for assignment: a payment returns while the branch is busy (review S8)', async () => {
    await prisma.employee.create({
      data: {
        email: 'busy@ramz.test',
        fullName: 'منى',
        passwordHash: 'x',
        role: 'EMPLOYEE',
        branchId: ctx.branch.id,
        lastSeenAt: new Date(),
      },
    });
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);

    // Another transaction holds the branch's assignment lock for 1.5 s (a long pass during a burst).
    let locked;
    const held = new Promise((resolve) => (locked = resolve));
    const holder = prisma.$transaction(
      async (tx) => {
        await lockBranchAssignment(ctx.branch.id, tx);
        locked();
        await new Promise((resolve) => setTimeout(resolve, 1500));
      },
      { timeout: 10_000 },
    );
    await held;

    const started = Date.now();
    expect(await payments.settle(paid(paymentId))).toBe('paid');
    expect(Date.now() - started).toBeLessThan(1000);
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED'); // not yet: the pass waits for the lock

    await holder;
    await idle();
    expect(await statusOf(t.id)).toBe('ASSIGNED');
  });

  it('with nobody online the ticket stays PAID_UNASSIGNED and the payment still succeeds', async () => {
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
    expect(await payments.settle(paid(paymentId))).toBe('paid');
    await idle(); // let the assignment pass run, so "stays unassigned" is a real check
    expect(await statusOf(t.id)).toBe('PAID_UNASSIGNED');
  });

  it('a duplicate or replayed settle does not assign twice', async () => {
    await prisma.employee.create({
      data: {
        email: 'sara@ramz.test',
        fullName: 'سارة',
        passwordHash: 'x',
        role: 'EMPLOYEE',
        branchId: ctx.branch.id,
        lastSeenAt: new Date(),
      },
    });
    const t = await ticket();
    const { paymentId } = await payments.createPaymentIntent(t.publicCode);
    const g = paid(paymentId);
    await Promise.all([payments.settle(g), payments.settle(g)]);
    await idle(); // assignment runs after settle returns (review S8)
    expect(await prisma.ticketEvent.count({ where: { ticketId: t.id, type: 'assigned' } })).toBe(1);
  });
});
