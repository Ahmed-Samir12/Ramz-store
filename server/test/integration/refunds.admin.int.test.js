import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { runRefundWorker } from '../../src/modules/refunds/refunds.service.js';
import { moneyTotals } from '../../src/modules/statistics/statistics.repository.js';
import {
  auditRows,
  createCatalog,
  createPayment,
  createStaff,
  createTicket,
  eventsOf,
  eventTypes,
  PASSWORD,
  refundRow,
  ticketRow,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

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

// The three admin routers mounted BEFORE the refunds router each carry their own copy of the guards and would answer
// 401/403 for refund paths, hiding a missing guard in the refunds router (ADR-023 decision 5). Replace them with
// empty routers so the guard assertions below are about the refunds router alone. Proven by removing requireAdmin.
vi.mock('../../src/modules/employees/employees.routes.js', async () => {
  const { Router } = await import('express');
  return { employeesAdminRouter: () => Router() };
});
vi.mock('../../src/modules/catalog-admin/catalog-admin.routes.js', async () => {
  const { Router } = await import('express');
  return { catalogAdminRouter: Router() };
});
vi.mock('../../src/modules/availability/availability.routes.js', async (importOriginal) => {
  const { Router } = await import('express');
  return { ...(await importOriginal()), availabilityAdminRouter: () => Router() };
});

const { createApp } = await import('../../src/app.js');

// T4.10 part 2 (ADR-035): the admin refund queue, through the real app, the real login, CSRF and Postgres.
// Only Moyasar is replaced (the network).
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const app = createApp();
let ctx;

async function login(over = {}) {
  const staff = await createStaff(ctx, over);
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  const call = (method, path) =>
    session.agent[method](`/api/v1${path}`).set('X-CSRF-Token', session.csrfToken);
  return {
    staff,
    session,
    get: (p) => call('get', p),
    post: (p, body = {}) => call('post', p).send(body),
  };
}

// A ticket in the state the worker leaves behind after giving up, with its FAILED refund.
async function failedCase({
  ticketStatus = 'REFUND_FAILED',
  code = 'HTTP_503',
  attempts = 6,
} = {}) {
  const ticket = await createTicket(ctx, { status: ticketStatus });
  const payment = await createPayment(ticket.id);
  const refund = await prisma.refund.create({
    data: {
      paymentId: payment.id,
      amountHalalas: 500,
      status: 'FAILED',
      attempts,
      lastErrorCode: code,
    },
  });
  return { ticket, payment, refund };
}

const moyasar = (c, over = {}) => ({
  id: c.payment.gatewayId,
  status: 'paid',
  amount: 500,
  currency: 'SAR',
  refundedHalalas: 0,
  paymentId: c.payment.id,
  ...over,
});

integrationDescribe('admin refund queue (T4.10 part 2) on a real database', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await resetDb();
    ctx = await createCatalog();
  });

  describe('who may use it', () => {
    it('refuses visitors, employees and temporary-password admins on every route', async () => {
      const c = await failedCase();
      const employee = await login();
      const temp = await login({ role: 'ADMIN', mustChangePassword: true });
      const routes = [
        ['get', '/admin/refunds'],
        ['post', `/admin/refunds/${c.refund.id}/retry`],
        ['post', `/admin/refunds/${c.refund.id}/close`],
        ['post', `/admin/tickets/${c.ticket.id}/queue-refund`],
      ];

      for (const [method, path] of routes) {
        const anonymous = await request(app)[method](`/api/v1${path}`).send({});
        expect([401, 403], `${method} ${path} anonymous`).toContain(anonymous.status);
        expect((await employee[method === 'get' ? 'get' : 'post'](path)).status).toBe(403);
        const tempRes = await temp[method === 'get' ? 'get' : 'post'](path);
        expect(tempRes.status).toBe(403);
        expect(tempRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
      }
      expect((await refundRow(c.refund.id)).status).toBe('FAILED'); // nothing moved
    });

    it('a state-changing call without the CSRF token is refused', async () => {
      const c = await failedCase();
      const admin = await login({ role: 'ADMIN' });
      const res = await admin.session.agent
        .post(`/api/v1/admin/refunds/${c.refund.id}/retry`)
        .send({});
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_INVALID');
      expect((await refundRow(c.refund.id)).status).toBe('FAILED');
    });

    it('rejects ids that are not plain positive integers', async () => {
      const admin = await login({ role: 'ADMIN' });
      for (const bad of ['abc', '1e3', '0', '-1', '99999999999', '%20']) {
        expect((await admin.post(`/admin/refunds/${bad}/retry`)).status).toBe(400);
        expect((await admin.post(`/admin/tickets/${bad}/queue-refund`)).status).toBe(400);
      }
    });
  });

  describe('the list', () => {
    it('shows failed refunds of ANY ticket state and timed-out tickets without a refund row, and nothing else', async () => {
      const stuck = await failedCase(); // ticket REFUND_FAILED
      const duplicate = await failedCase({
        ticketStatus: 'COMPLETED',
        code: 'GATEWAY_PARTLY_REFUNDED',
      });

      // not listed: pending, succeeded
      const pendingTicket = await createTicket(ctx, { status: 'REFUND_PENDING' });
      await prisma.refund.create({
        data: { paymentId: (await createPayment(pendingTicket.id)).id, amountHalalas: 500 },
      });
      const doneTicket = await createTicket(ctx, { status: 'REFUNDED' });
      await prisma.refund.create({
        data: {
          paymentId: (await createPayment(doneTicket.id)).id,
          amountHalalas: 500,
          status: 'SUCCEEDED',
          gatewayRefundId: 'g',
        },
      });

      const repairable = await createTicket(ctx, { status: 'TIMED_OUT' });
      await createPayment(repairable.id, { amountHalalas: 500 });
      const noMoney = await createTicket(ctx, { status: 'TIMED_OUT' });

      const admin = await login({ role: 'ADMIN' });
      const res = await admin.get('/admin/refunds');

      expect(res.status).toBe(200);
      expect(res.body.failedRefunds.map((r) => r.refundId).sort()).toEqual(
        [stuck.refund.id, duplicate.refund.id].sort(),
      );
      const dup = res.body.failedRefunds.find((r) => r.refundId === duplicate.refund.id);
      expect(dup).toMatchObject({
        ticketStatus: 'COMPLETED',
        lastErrorCode: 'GATEWAY_PARTLY_REFUNDED',
        amountHalalas: 500,
        attempts: 6,
      });
      expect(res.body.timedOutWithoutRefund).toEqual([
        expect.objectContaining({ ticketId: repairable.id, canQueue: true }),
        expect.objectContaining({ ticketId: noMoney.id, canQueue: false }),
      ]);
    });

    it('carries no customer data at all', async () => {
      await failedCase();
      await createTicket(ctx, { status: 'TIMED_OUT' });
      const admin = await login({ role: 'ADMIN' });
      const text = JSON.stringify((await admin.get('/admin/refunds')).body);
      for (const secret of ['عميل سري', '966501234567', 'secret-customer@example.com']) {
        expect(text).not.toContain(secret);
      }
    });

    it('is empty when nothing is stuck', async () => {
      const admin = await login({ role: 'ADMIN' });
      expect((await admin.get('/admin/refunds')).body).toEqual({
        failedRefunds: [],
        timedOutWithoutRefund: [],
      });
    });
  });

  describe('retry a failed refund', () => {
    it('REFUND_FAILED ticket -> REFUND_PENDING, refund PENDING with attempts 0, event, audit', async () => {
      const c = await failedCase();
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/refunds/${c.refund.id}/retry`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ refundId: c.refund.id, ticketId: c.ticket.id });
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_PENDING');
      const refund = await refundRow(c.refund.id);
      expect(refund).toMatchObject({ status: 'PENDING', attempts: 0, lastErrorCode: null });
      expect(refund.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);

      const events = await eventsOf(c.ticket.id);
      expect(events.map((e) => e.type)).toEqual(['refund_retried']);
      expect(events[0]).toMatchObject({ actorType: 'ADMIN', actorId: admin.staff.id });
      expect(events[0].data).toEqual({
        refundId: c.refund.id,
        paymentId: c.payment.id,
        amountHalalas: 500,
      });
      expect(await auditRows('refund.retry')).toEqual([
        expect.objectContaining({
          actorId: admin.staff.id,
          targetType: 'refund',
          targetId: String(c.refund.id),
        }),
      ]);
    });

    it('a refund whose ticket does not move (duplicate charge) is reset and the ticket stays put', async () => {
      const c = await failedCase({ ticketStatus: 'COMPLETED' });
      const admin = await login({ role: 'ADMIN' });

      expect((await admin.post(`/admin/refunds/${c.refund.id}/retry`)).status).toBe(200);

      expect((await ticketRow(c.ticket.id)).status).toBe('COMPLETED');
      expect((await refundRow(c.refund.id)).status).toBe('PENDING');
      expect(await eventTypes(c.ticket.id)).toEqual(['refund_retried']);
    });

    it('refuses a refund that is not FAILED and changes nothing', async () => {
      const ticket = await createTicket(ctx, { status: 'REFUND_PENDING' });
      const payment = await createPayment(ticket.id);
      const refund = await prisma.refund.create({
        data: { paymentId: payment.id, amountHalalas: 500, attempts: 2 },
      });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/refunds/${refund.id}/retry`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('REFUND_NOT_FAILED');
      expect(await refundRow(refund.id)).toMatchObject({ status: 'PENDING', attempts: 2 });
      expect(await eventTypes(ticket.id)).toEqual([]);
      expect(await auditRows('refund.retry')).toEqual([]);
    });

    it('answers 404 for a refund that does not exist', async () => {
      const admin = await login({ role: 'ADMIN' });
      expect((await admin.post('/admin/refunds/424242/retry')).status).toBe(404);
    });

    it('two admins clicking at once: exactly one wins, one event, one audit row', async () => {
      const c = await failedCase();
      const a = await login({ role: 'ADMIN' });
      const b = await login({ role: 'ADMIN' });

      const results = await Promise.all([
        a.post(`/admin/refunds/${c.refund.id}/retry`),
        b.post(`/admin/refunds/${c.refund.id}/retry`),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await eventTypes(c.ticket.id)).toEqual(['refund_retried']);
      expect(await auditRows('refund.retry')).toHaveLength(1);
    });

    it('then the worker finishes it: refunded once, ticket REFUNDED, one email', async () => {
      const c = await failedCase();
      const admin = await login({ role: 'ADMIN' });
      await admin.post(`/admin/refunds/${c.refund.id}/retry`);
      gw.getPayment.mockResolvedValueOnce(moyasar(c));
      gw.refundPayment.mockResolvedValueOnce(
        moyasar(c, { status: 'refunded', refundedHalalas: 500 }),
      );

      await runRefundWorker();

      expect(gw.refundPayment).toHaveBeenCalledTimes(1);
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
      expect((await refundRow(c.refund.id)).status).toBe('SUCCEEDED');
      expect(await prisma.emailOutbox.count({ where: { ticketId: c.ticket.id } })).toBe(1);
    });

    it('if the money was already returned in the Moyasar dashboard, the retry records it and refunds nothing', async () => {
      const c = await failedCase({ code: 'GATEWAY_PARTLY_REFUNDED' });
      const admin = await login({ role: 'ADMIN' });
      await admin.post(`/admin/refunds/${c.refund.id}/retry`);
      gw.getPayment.mockResolvedValueOnce(moyasar(c, { status: 'refunded', refundedHalalas: 500 }));

      await runRefundWorker();

      expect(gw.refundPayment).not.toHaveBeenCalled();
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
    });
  });

  describe('queue a refund for a timed-out ticket', () => {
    it('creates the refund row with the amount actually charged and moves the ticket, with event and audit', async () => {
      const ticket = await createTicket(ctx, {
        status: 'TIMED_OUT',
      });
      const payment = await createPayment(ticket.id, { amountHalalas: 450 });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${ticket.id}/queue-refund`);

      expect(res.status).toBe(200);
      expect((await ticketRow(ticket.id)).status).toBe('REFUND_PENDING');
      const refund = await prisma.refund.findUniqueOrThrow({ where: { paymentId: payment.id } });
      expect(refund).toMatchObject({ status: 'PENDING', amountHalalas: 450, attempts: 0 });
      const events = await eventsOf(ticket.id);
      expect(events.map((e) => e.type)).toEqual(['refund_requested']);
      expect(events[0]).toMatchObject({ actorType: 'ADMIN', actorId: admin.staff.id });
      expect(await auditRows('refund.queue')).toHaveLength(1);
    });

    it('without a PAID payment there is nothing the system may refund: 409, nothing changes', async () => {
      const ticket = await createTicket(ctx, { status: 'TIMED_OUT' });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${ticket.id}/queue-refund`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('NO_PAID_PAYMENT');
      expect((await ticketRow(ticket.id)).status).toBe('TIMED_OUT');
      expect(await prisma.refund.count()).toBe(0);
      expect(await auditRows('refund.queue')).toEqual([]);
    });

    it('refuses a ticket that is not TIMED_OUT (a completed ticket is never refunded from here)', async () => {
      const ticket = await createTicket(ctx, { status: 'COMPLETED' });
      await createPayment(ticket.id);
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${ticket.id}/queue-refund`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TICKET_NOT_TIMED_OUT');
      expect(await prisma.refund.count()).toBe(0);
    });

    it('a double click creates one refund row and one event', async () => {
      const ticket = await createTicket(ctx, { status: 'TIMED_OUT' });
      await createPayment(ticket.id);
      const a = await login({ role: 'ADMIN' });
      const b = await login({ role: 'ADMIN' });

      const results = await Promise.all([
        a.post(`/admin/tickets/${ticket.id}/queue-refund`),
        b.post(`/admin/tickets/${ticket.id}/queue-refund`),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await prisma.refund.count()).toBe(1);
      expect(await eventTypes(ticket.id)).toEqual(['refund_requested']);
    });

    it('answers 404 for a ticket that does not exist', async () => {
      const admin = await login({ role: 'ADMIN' });
      expect((await admin.post('/admin/tickets/424242/queue-refund')).status).toBe(404);
    });
  });

  describe('close a failed refund by hand (ADR-059)', () => {
    const NOTE = 'أعيد المبلغ بتحويل بنكي للعميل بتاريخ اليوم.';

    it('REFUND_FAILED ticket -> REFUNDED, refund MANUAL with who/when/why, event, audit, Moyasar never called', async () => {
      const c = await failedCase({ code: 'GATEWAY_PAYMENT_MISMATCH' });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/refunds/${c.refund.id}/close`, { note: `  ${NOTE}  ` });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ refundId: c.refund.id, ticketId: c.ticket.id });
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUNDED');
      const refund = await refundRow(c.refund.id);
      expect(refund).toMatchObject({
        status: 'MANUAL',
        closedById: admin.staff.id,
        closeNote: NOTE,
      });
      expect(refund.closedAt).toBeInstanceOf(Date);

      const events = await eventsOf(c.ticket.id);
      expect(events.map((e) => e.type)).toEqual(['refunded']);
      expect(events[0]).toMatchObject({ actorType: 'ADMIN', actorId: admin.staff.id });
      expect(events[0].data).toEqual({
        refundId: c.refund.id,
        paymentId: c.payment.id,
        amountHalalas: 500,
        byHand: true,
      });
      expect(await auditRows('refund.close_by_hand')).toEqual([
        expect.objectContaining({
          actorId: admin.staff.id,
          targetType: 'refund',
          targetId: String(c.refund.id),
        }),
      ]);
      expect(gw.getPayment).not.toHaveBeenCalled();
      expect(gw.refundPayment).not.toHaveBeenCalled();

      // it leaves the queue, and the worker never picks it up again
      const queue = await admin.get('/admin/refunds');
      expect(queue.body.failedRefunds).toEqual([]);
      await runRefundWorker();
      expect(gw.getPayment).not.toHaveBeenCalled();
      expect((await refundRow(c.refund.id)).status).toBe('MANUAL');
    });

    it('statistics count the closed refund as money returned', async () => {
      const c = await failedCase();
      await prisma.payment.update({
        where: { id: c.payment.id },
        data: { paidAt: new Date(Date.now() - 60_000) },
      });
      const admin = await login({ role: 'ADMIN' });
      const range = {
        from: new Date(Date.now() - 3_600_000),
        to: new Date(Date.now() + 3_600_000),
      };
      const before = await moneyTotals(range);

      expect((await admin.post(`/admin/refunds/${c.refund.id}/close`, { note: NOTE })).status).toBe(
        200,
      );

      const after = await moneyTotals(range);
      expect(after.refundedHalalas - before.refundedHalalas).toBe(500);
      expect(after.collectedHalalas).toBe(before.collectedHalalas);
    });

    it('a ticket in another state (duplicate charge) stays put and gets an event', async () => {
      const c = await failedCase({ ticketStatus: 'COMPLETED' });
      const admin = await login({ role: 'ADMIN' });

      expect((await admin.post(`/admin/refunds/${c.refund.id}/close`, { note: NOTE })).status).toBe(
        200,
      );

      expect((await ticketRow(c.ticket.id)).status).toBe('COMPLETED');
      expect((await refundRow(c.refund.id)).status).toBe('MANUAL');
      expect(await eventTypes(c.ticket.id)).toEqual(['refund_closed_by_hand']);
    });

    it('needs a note of 10 to 500 characters and nothing else', async () => {
      const c = await failedCase();
      const admin = await login({ role: 'ADMIN' });
      for (const body of [
        {},
        { note: '' },
        { note: 'قصيرة' },
        { note: 'x'.repeat(501) },
        { note: NOTE, extra: 1 },
        { note: 'سطر\u0000آخر طويل بما يكفي' },
      ]) {
        const res = await admin.post(`/admin/refunds/${c.refund.id}/close`, body);
        expect(res.status, JSON.stringify(body)).toBe(400);
      }
      expect((await refundRow(c.refund.id)).status).toBe('FAILED');
      expect((await ticketRow(c.ticket.id)).status).toBe('REFUND_FAILED');
    });

    it('refuses a refund that is not FAILED, twice in a row, or unknown, and changes nothing', async () => {
      const ticket = await createTicket(ctx, { status: 'REFUND_PENDING' });
      const payment = await createPayment(ticket.id);
      const pending = await prisma.refund.create({
        data: { paymentId: payment.id, amountHalalas: 500 },
      });
      const c = await failedCase();
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/refunds/${pending.id}/close`, { note: NOTE });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('REFUND_NOT_FAILED');
      expect((await refundRow(pending.id)).status).toBe('PENDING');

      expect((await admin.post(`/admin/refunds/${c.refund.id}/close`, { note: NOTE })).status).toBe(
        200,
      );
      const again = await admin.post(`/admin/refunds/${c.refund.id}/close`, { note: NOTE });
      expect(again.status).toBe(409);
      expect(await eventTypes(c.ticket.id)).toEqual(['refunded']);
      expect(await auditRows('refund.close_by_hand')).toHaveLength(1);

      expect((await admin.post('/admin/refunds/424242/close', { note: NOTE })).status).toBe(404);
    });

    it('a retry and a close of the same refund at once: exactly one wins', async () => {
      const c = await failedCase();
      const admin = await login({ role: 'ADMIN' });
      const [a, b] = await Promise.all([
        admin.post(`/admin/refunds/${c.refund.id}/retry`),
        admin.post(`/admin/refunds/${c.refund.id}/close`, { note: NOTE }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      const refund = await refundRow(c.refund.id);
      expect(refund.status).toBe(a.status === 200 ? 'PENDING' : 'MANUAL');
    });

    it('the database refuses a MANUAL row without who, when and why', async () => {
      const c = await failedCase();
      await expect(
        prisma.$executeRaw`UPDATE refunds SET status = 'MANUAL' WHERE id = ${c.refund.id}`,
      ).rejects.toThrow(/refunds_manual_close_recorded/);
    });
  });
});
