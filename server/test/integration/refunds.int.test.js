import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { MAX_ATTEMPTS } from '../../src/modules/refunds/refunds.policy.js';
import * as refundRepo from '../../src/modules/refunds/refunds.repository.js';
import { attemptRefund, runRefundWorker } from '../../src/modules/refunds/refunds.service.js';
import { resetDb } from '../helpers/db.js';

const gw = vi.hoisted(() => {
  class GatewayError extends Error {
    constructor(status, code = 'GATEWAY_ERROR') {
      super(`Moyasar request failed (${status})`);
      this.status = status;
      this.code = code;
    }
  }
  return { getPayment: vi.fn(), refundPayment: vi.fn(), GatewayError };
});
vi.mock('../../src/modules/payments/gateway.js', () => gw);

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const HOUR = 60 * 60 * 1000;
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

// A ticket, its PAID payment and its refund row. Defaults to what the sweeper leaves behind.
async function refundCase({ status = 'REFUND_PENDING', amount = 500, refund = {} } = {}) {
  seq += 1;
  const ticket = await prisma.ticket.create({
    data: {
      publicCode: `RZ-RFD${String(seq).padStart(5, '0')}`,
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
      status,
      paidAt: new Date(Date.now() - 26 * HOUR),
      dueAt: new Date(Date.now() - 2 * HOUR),
      timedOutAt: status === 'REFUND_PENDING' ? new Date() : null,
    },
  });
  const payment = await prisma.payment.create({
    data: {
      ticketId: ticket.id,
      amountHalalas: 500,
      status: 'PAID',
      paidAt: new Date(),
      gatewayId: randomUUID(),
    },
  });
  const row = await prisma.refund.create({
    data: { paymentId: payment.id, amountHalalas: amount, ...refund },
  });
  return { ticket, payment, refund: row };
}

// What Moyasar answers for a payment of this case.
const moyasar = (c, over = {}) => ({
  id: c.payment.gatewayId,
  status: 'paid',
  amount: 500,
  currency: 'SAR',
  refundedHalalas: 0,
  paymentId: c.payment.id,
  ...over,
});
const refundedAnswer = (c) => moyasar(c, { status: 'refunded', refundedHalalas: 500 });

const refundRow = (id) => prisma.refund.findUniqueOrThrow({ where: { id } });
const ticketRow = (id) => prisma.ticket.findUniqueOrThrow({ where: { id } });
const eventTypes = async (ticketId) =>
  (await prisma.ticketEvent.findMany({ where: { ticketId }, orderBy: { id: 'asc' } })).map(
    (e) => e.type,
  );
const outbox = (ticketId) => prisma.emailOutbox.findMany({ where: { ticketId } });
const makeDue = (id, extra = {}) =>
  prisma.refund.update({
    where: { id },
    data: { nextAttemptAt: new Date(Date.now() - 1000), ...extra },
  });

integrationDescribe('refund worker (T4.10) on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    ctx = await setup();
    gw.getPayment.mockReset();
    gw.refundPayment.mockReset();
  });

  it('fetches first, refunds once, then closes the refund, the ticket and queues the email', async () => {
    const c = await refundCase();
    gw.getPayment.mockResolvedValue(moyasar(c));
    gw.refundPayment.mockResolvedValue(refundedAnswer(c));

    expect(await runRefundWorker()).toMatchObject({ refunded: 1 });

    expect(gw.getPayment).toHaveBeenCalledBefore(gw.refundPayment);
    expect(gw.refundPayment).toHaveBeenCalledTimes(1);
    expect(gw.refundPayment).toHaveBeenCalledWith(c.payment.gatewayId, 500);

    const refund = await refundRow(c.refund.id);
    expect(refund).toMatchObject({
      status: 'SUCCEEDED',
      gatewayRefundId: c.payment.gatewayId,
      attempts: 1,
      lastErrorCode: null,
    });
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
    expect(await eventTypes(c.ticket.id)).toEqual(['refunded']);
    expect((await outbox(c.ticket.id)).map((m) => m.kind)).toEqual(['TICKET_REFUNDED']);
  });

  it('a second run changes nothing and never calls Moyasar again', async () => {
    const c = await refundCase();
    gw.getPayment.mockResolvedValue(moyasar(c));
    gw.refundPayment.mockResolvedValue(refundedAnswer(c));
    await runRefundWorker();
    gw.getPayment.mockClear();

    expect(await runRefundWorker()).toEqual({ refunded: 0, retry: 0, failed: 0, skipped: 0 });
    expect(gw.getPayment).not.toHaveBeenCalled();
    expect(gw.refundPayment).toHaveBeenCalledTimes(1);
  });

  it('a payment Moyasar already shows as refunded is recorded, NOT refunded again', async () => {
    const c = await refundCase();
    gw.getPayment.mockResolvedValue(refundedAnswer(c));

    await runRefundWorker();

    expect(gw.refundPayment).not.toHaveBeenCalled();
    expect((await refundRow(c.refund.id)).status).toBe('SUCCEEDED');
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
  });

  it('a timeout during the refund is retried later, and the retry finds it already paid', async () => {
    const c = await refundCase();
    gw.getPayment.mockResolvedValueOnce(moyasar(c));
    gw.refundPayment.mockRejectedValueOnce(new gw.GatewayError(0, 'GATEWAY_UNREACHABLE'));

    expect(await runRefundWorker()).toMatchObject({ retry: 1 });
    const waiting = await refundRow(c.refund.id);
    expect(waiting).toMatchObject({
      status: 'PENDING',
      attempts: 1,
      lastErrorCode: 'GATEWAY_UNREACHABLE',
    });
    expect(waiting.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 5 * 60 * 1000);
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_PENDING');

    // Not due yet: a second run leaves it alone.
    expect(await runRefundWorker()).toMatchObject({ refunded: 0, retry: 0 });

    // The request had reached Moyasar after all. The retry fetches first, sees "refunded", and sends nothing.
    await makeDue(c.refund.id);
    gw.getPayment.mockResolvedValueOnce(refundedAnswer(c));
    expect(await runRefundWorker()).toMatchObject({ refunded: 1 });
    expect(gw.refundPayment).toHaveBeenCalledTimes(1); // the first, timed-out call only
    expect(await refundRow(c.refund.id)).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
  });

  it('after the last attempt it stops: refund FAILED, ticket REFUND_FAILED, event with the code', async () => {
    const c = await refundCase();
    gw.getPayment.mockResolvedValue(moyasar(c));
    gw.refundPayment.mockRejectedValue(new gw.GatewayError(500));

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await runRefundWorker();
      await makeDue(c.refund.id);
    }

    expect(await refundRow(c.refund.id)).toMatchObject({
      status: 'FAILED',
      attempts: MAX_ATTEMPTS,
      lastErrorCode: 'HTTP_500',
    });
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_FAILED');
    expect(await eventTypes(c.ticket.id)).toEqual(['refund_failed']);
    expect(gw.refundPayment).toHaveBeenCalledTimes(MAX_ATTEMPTS);

    // Nothing is retried after that.
    await runRefundWorker();
    expect(gw.refundPayment).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });

  it('a refund whose attempts ran out during a crash is closed by the next run', async () => {
    const c = await refundCase({ refund: { attempts: MAX_ATTEMPTS } });
    await makeDue(c.refund.id);

    expect(await runRefundWorker()).toMatchObject({ failed: 1 });

    expect(gw.getPayment).not.toHaveBeenCalled();
    expect(await refundRow(c.refund.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'ATTEMPTS_EXHAUSTED',
    });
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_FAILED');
  });

  it('a row without an amount never reaches Moyasar', async () => {
    const c = await refundCase({ amount: null });

    await runRefundWorker();

    expect(gw.getPayment).not.toHaveBeenCalled();
    expect(gw.refundPayment).not.toHaveBeenCalled();
    expect(await refundRow(c.refund.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'AMOUNT_MISSING',
    });
    expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_FAILED');
  });

  it('a part-refunded payment is handed to a human, not refunded in full', async () => {
    const c = await refundCase();
    gw.getPayment.mockResolvedValue(moyasar(c, { refundedHalalas: 200 }));

    await runRefundWorker();

    expect(gw.refundPayment).not.toHaveBeenCalled();
    expect(await refundRow(c.refund.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'GATEWAY_PARTLY_REFUNDED',
    });
  });

  it('a Moyasar payment that belongs to another ticket is never refunded', async () => {
    const mine = await refundCase();
    const other = await refundCase();
    gw.getPayment.mockResolvedValue(moyasar(mine, { paymentId: other.payment.id }));

    await prisma.refund.delete({ where: { id: other.refund.id } }); // only `mine` is due

    await runRefundWorker();

    expect(gw.refundPayment).not.toHaveBeenCalled();
    expect(await refundRow(mine.refund.id)).toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'GATEWAY_PAYMENT_MISMATCH',
    });
  });

  it('a payment Moyasar does not know, or a refund it does not confirm, is not marked as paid out', async () => {
    const unknown = await refundCase();
    gw.getPayment.mockResolvedValueOnce(null);
    await runRefundWorker();
    expect((await refundRow(unknown.refund.id)).lastErrorCode).toBe('GATEWAY_PAYMENT_NOT_FOUND');
    expect((await refundRow(unknown.refund.id)).status).toBe('FAILED');

    const unconfirmed = await refundCase();
    gw.getPayment.mockResolvedValue(moyasar(unconfirmed));
    gw.refundPayment.mockResolvedValue(moyasar(unconfirmed)); // still "paid", nothing returned
    await runRefundWorker();
    expect(await refundRow(unconfirmed.refund.id)).toMatchObject({
      status: 'PENDING',
      lastErrorCode: 'REFUND_NOT_CONFIRMED',
    });
    expect((await ticketRow(unconfirmed.ticket.id)).status).toBe('REFUND_PENDING');
  });

  it('a duplicate charge is refunded without touching the ticket or emailing the customer', async () => {
    const c = await refundCase({ status: 'PAID_UNASSIGNED' });
    gw.getPayment.mockResolvedValue(moyasar(c));
    gw.refundPayment.mockResolvedValue(refundedAnswer(c));

    await runRefundWorker();

    expect((await refundRow(c.refund.id)).status).toBe('SUCCEEDED');
    expect((await ticketRow(c.ticket.id)).status).toBe('PAID_UNASSIGNED');
    expect(await eventTypes(c.ticket.id)).toEqual(['refund_succeeded']);
    expect(await outbox(c.ticket.id)).toEqual([]);
  });

  it('an admin-retried ticket (REFUND_FAILED) ends as REFUNDED when the refund finally works', async () => {
    const c = await refundCase({ status: 'REFUND_FAILED' });
    gw.getPayment.mockResolvedValue(moyasar(c));
    gw.refundPayment.mockResolvedValue(refundedAnswer(c));

    await runRefundWorker();

    expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
  });

  it('three workers at the same time refund each of 6 payments exactly once', async () => {
    const cases = [];
    for (let i = 0; i < 6; i += 1) cases.push(await refundCase());
    const byGatewayId = new Map(cases.map((c) => [c.payment.gatewayId, c]));
    gw.getPayment.mockImplementation(async (id) => moyasar(byGatewayId.get(id)));
    gw.refundPayment.mockImplementation(async (id) => {
      await new Promise((resolve) => setTimeout(resolve, 20)); // keep the workers overlapping
      return refundedAnswer(byGatewayId.get(id));
    });

    await Promise.all([runRefundWorker(), runRefundWorker(), runRefundWorker()]);

    expect(gw.refundPayment).toHaveBeenCalledTimes(6);
    const ids = gw.refundPayment.mock.calls.map(([id]) => id);
    expect(new Set(ids).size).toBe(6);
    const rows = await prisma.refund.findMany();
    expect(rows.every((r) => r.status === 'SUCCEEDED' && r.attempts === 1)).toBe(true);
  });

  it('does not touch a refund that is not due yet', async () => {
    const c = await refundCase({ refund: { nextAttemptAt: new Date(Date.now() + HOUR) } });

    await runRefundWorker();

    expect(gw.getPayment).not.toHaveBeenCalled();
    expect(await refundRow(c.refund.id)).toMatchObject({ status: 'PENDING', attempts: 0 });
  });
  // ---- review S6 (ADR-042): a worker that stalled past its lease ---------------------------------------------------
  describe('a stale attempt (its lease ended and another worker claimed the row)', () => {
    // Worker A claims, then "stalls": its lease is ended by hand and worker B claims the row (attempts 2).
    async function staleAndCurrent() {
      const c = await refundCase();
      const stale = await refundRepo.claimNext();
      await makeDue(c.refund.id);
      const current = await refundRepo.claimNext();
      expect([stale?.attempts, current?.attempts]).toEqual([1, 2]);
      return { c, stale, current };
    }

    it('never asks Moyasar to refund', async () => {
      const { c, stale } = await staleAndCurrent();
      gw.getPayment.mockResolvedValue(moyasar(c));

      expect(await attemptRefund(stale)).toBe('skipped');
      expect(gw.refundPayment).not.toHaveBeenCalled();
      expect(await refundRow(c.refund.id)).toMatchObject({ status: 'PENDING', attempts: 2 });
    });

    it('cannot finish the row; the current attempt finishes it once', async () => {
      const { c, stale, current } = await staleAndCurrent();
      gw.getPayment.mockResolvedValue(refundedAnswer(c)); // the money already moved

      await attemptRefund(stale);
      expect(await refundRow(c.refund.id)).toMatchObject({ status: 'PENDING' });
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_PENDING');

      expect(await attemptRefund(current)).toBe('refunded');
      expect((await refundRow(c.refund.id)).status).toBe('SUCCEEDED');
      expect(await eventTypes(c.ticket.id)).toEqual(['refunded']);
      expect(await outbox(c.ticket.id)).toHaveLength(1);
    });

    it('cannot give up the row or move the current lease', async () => {
      const { c, stale } = await staleAndCurrent();
      const leaseBefore = (await refundRow(c.refund.id)).nextAttemptAt;

      gw.getPayment.mockResolvedValue(null); // would give up: GATEWAY_PAYMENT_NOT_FOUND
      await attemptRefund(stale);
      gw.getPayment.mockRejectedValue(new gw.GatewayError(503)); // would schedule a retry
      await attemptRefund(stale);

      expect(await refundRow(c.refund.id)).toMatchObject({
        status: 'PENDING',
        attempts: 2,
        lastErrorCode: null,
        nextAttemptAt: leaseBefore,
      });
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_PENDING');
    });
  });
});
