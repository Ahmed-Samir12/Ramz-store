import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import { sweepExpiredTickets } from '../../src/modules/tickets/timeout.service.js';
import {
  auditRows,
  createCatalog,
  createStaff,
  createTicket,
  eventsOf,
  eventTypes,
  HOUR,
  MIN,
  PASSWORD,
  ticketRow,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

// The presence router (mounted just before the ticket router) carries its own copy of the guards for every
// /api/v1/staff/* path and would hide a missing guard here. Replace it with an empty router, so the guard assertions
// below are about the ticket router alone (proven by removing requireEmployee).
vi.mock('../../src/modules/availability/availability.routes.js', async (importOriginal) => {
  const { Router } = await import('express');
  return { ...(await importOriginal()), presenceRouter: () => Router() };
});

const { createApp } = await import('../../src/app.js');

// T4.6 + T4.7 (ADR-036): the employee's own tickets, Start and Complete, through the real app, the real login, CSRF
// and Postgres. Nothing is mocked.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const app = createApp();
let ctx;

async function login(over = {}) {
  const staff = await createStaff(ctx, over);
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  const call = (method, path) =>
    session.agent[method](`/api/v1/staff/tickets${path}`).set('X-CSRF-Token', session.csrfToken);
  return { staff, session, get: (p = '') => call('get', p), post: (p) => call('post', p).send({}) };
}

const mine = (employee, over = {}) =>
  createTicket(ctx, { status: 'ASSIGNED', employeeId: employee.id, ...over });

integrationDescribe('employee tickets (T4.6, T4.7) on a real database', () => {
  beforeEach(async () => {
    await idle();
    await resetDb();
    ctx = await createCatalog();
  });

  describe('who may use it', () => {
    it('refuses visitors, admins and temporary-password employees on every route', async () => {
      const owner = await login();
      const t = await mine(owner.staff);
      const admin = await login({ role: 'ADMIN' });
      const temp = await login({ mustChangePassword: true });
      const routes = [
        ['get', ''],
        ['get', `/${t.publicCode}`],
        ['post', `/${t.publicCode}/start`],
        ['post', `/${t.publicCode}/complete`],
      ];

      for (const [method, path] of routes) {
        const anonymous = await request(app)[method](`/api/v1/staff/tickets${path}`).send({});
        expect([401, 403], `${method} ${path}`).toContain(anonymous.status);
        expect((await admin[method === 'get' ? 'get' : 'post'](path)).status).toBe(403);
        const res = await temp[method === 'get' ? 'get' : 'post'](path);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
      }
      expect((await ticketRow(t.id)).status).toBe('ASSIGNED'); // nothing moved
    });

    it('a POST without the CSRF token is refused', async () => {
      const owner = await login();
      const t = await mine(owner.staff);
      const res = await owner.session.agent
        .post(`/api/v1/staff/tickets/${t.publicCode}/start`)
        .send({});
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_INVALID');
      expect((await ticketRow(t.id)).status).toBe('ASSIGNED');
    });

    it('rejects a code that is not a ticket code', async () => {
      const owner = await login();
      for (const bad of [
        'abc',
        'RZ-abcd2345',
        'RZ-ABCD234',
        'RZ-ABCD2340',
        '1',
        'RZ-ABCD2345%20',
      ]) {
        expect((await owner.get(`/${bad}`)).status, bad).toBe(400);
        expect((await owner.post(`/${bad}/start`)).status, bad).toBe(400);
      }
    });
  });

  describe('the list', () => {
    it('shows my open tickets by deadline, then my recent completed ones, and nothing of anybody else', async () => {
      const me = await login();
      const other = await createStaff(ctx);
      const later = await mine(me.staff, { dueAt: new Date(Date.now() + 20 * HOUR) });
      const sooner = await mine(me.staff, {
        status: 'IN_PROGRESS',
        dueAt: new Date(Date.now() + 2 * HOUR),
      });
      const done = await mine(me.staff, { status: 'COMPLETED' });

      // not shown
      await mine(other); // someone else's
      // completed AND notified more than 24 h ago (an un-notified one stays: T5.3 reminders)
      await mine(me.staff, {
        status: 'COMPLETED',
        completedAt: new Date(Date.now() - 30 * HOUR),
        notifiedAt: new Date(Date.now() - 29 * HOUR),
        notifiedById: me.staff.id,
      });
      await createTicket(ctx, { status: 'PAID_UNASSIGNED' }); // waiting, nobody's
      await mine(me.staff, {
        status: 'TIMED_OUT',
        paidAt: new Date(Date.now() - 26 * HOUR),
        dueAt: new Date(Date.now() - 2 * HOUR),
      });

      const res = await me.get();

      expect(res.status).toBe(200);
      expect(res.body.tickets.map((x) => x.publicCode)).toEqual([
        sooner.publicCode,
        later.publicCode,
        done.publicCode,
      ]);
      expect(Math.abs(new Date(res.body.serverNow).getTime() - Date.now())).toBeLessThan(5000);
    });

    it('T5.3: un-notified completed tickets stay, oldest first, after the open ones and before the notified ones', async () => {
      const me = await login();
      const open = await mine(me.staff);
      const notifiedRecent = await mine(me.staff, {
        status: 'COMPLETED',
        completedAt: new Date(Date.now() - 2 * HOUR),
        notifiedAt: new Date(Date.now() - HOUR),
        notifiedById: me.staff.id,
      });
      const fresh = await mine(me.staff, {
        status: 'COMPLETED',
        completedAt: new Date(Date.now() - 10 * MIN),
      });
      const veryOld = await mine(me.staff, {
        status: 'COMPLETED',
        completedAt: new Date(Date.now() - 72 * HOUR),
      });
      const old = await mine(me.staff, {
        status: 'COMPLETED',
        completedAt: new Date(Date.now() - 3 * HOUR),
      });

      const { tickets } = (await me.get()).body;

      expect(tickets.map((x) => x.publicCode)).toEqual([
        open.publicCode,
        veryOld.publicCode,
        old.publicCode,
        fresh.publicCode,
        notifiedRecent.publicCode,
      ]);
      const late = Object.fromEntries(tickets.map((x) => [x.publicCode, x.notifyLate]));
      expect(late).toEqual({
        [open.publicCode]: false,
        [veryOld.publicCode]: true, // 72 h: late
        [old.publicCode]: true, // 3 h: late
        [fresh.publicCode]: false, // 10 min: not yet (30-minute threshold)
        [notifiedRecent.publicCode]: false,
      });
      expect(tickets.at(-1).notifiedAt).toEqual(expect.any(String));
      expect(tickets[1].notifiedAt).toBeNull();
    });

    it('carries no customer data', async () => {
      const me = await login();
      await mine(me.staff);
      const text = JSON.stringify((await me.get()).body);
      for (const secret of ['عميل سري', '966501234567', 'secret-customer@example.com']) {
        expect(text).not.toContain(secret);
      }
    });
  });

  describe('one ticket', () => {
    it('another employee gets the same 404 as for a code that does not exist, for every route', async () => {
      const owner = await login();
      const intruder = await login();
      const t = await mine(owner.staff);

      for (const [method, path] of [
        ['get', `/${t.publicCode}`],
        ['post', `/${t.publicCode}/start`],
        ['post', `/${t.publicCode}/complete`],
      ]) {
        const theirs = await intruder[method](path);
        const unknown = await intruder[method](path.replace(t.publicCode, 'RZ-ZZZZZZZZ'));
        expect(theirs.status, `${method} ${path}`).toBe(404);
        expect(theirs.body.error.code).toBe(unknown.body.error.code);
        expect(theirs.body.error.message).toBe(unknown.body.error.message);
      }
      expect((await ticketRow(t.id)).status).toBe('ASSIGNED');
      expect(await eventTypes(t.id)).toEqual([]);
    });

    it('shows the answers labelled from the booking-time snapshot, and NO phone before completion', async () => {
      const me = await login();
      const t = await mine(me.staff, {
        details: {
          fields: [
            { name: 'name_on_doc', label: 'الاسم في الوثيقة', type: 'text', required: true },
            { name: 'copies', label: 'عدد النسخ', type: 'number', required: false },
            { name: 'urgent', label: 'عاجل', type: 'checkbox', required: false },
          ],
          values: { name_on_doc: '<script>alert(1)</script>', copies: 3, urgent: true, stray: 'x' },
        },
      });

      const res = await me.get(`/${t.publicCode}`);

      expect(res.status).toBe(200);
      expect(res.body.ticket).toMatchObject({
        publicCode: t.publicCode,
        status: 'ASSIGNED',
        serviceName: 'تصوير',
        branchName: 'فرع',
        customerName: 'عميل سري',
        customerPhone: null,
        whatsappUrl: null,
      });
      expect(res.body.ticket.answers).toEqual([
        {
          name: 'name_on_doc',
          label: 'الاسم في الوثيقة',
          type: 'text',
          value: '<script>alert(1)</script>',
        },
        { name: 'copies', label: 'عدد النسخ', type: 'number', value: 3 },
        { name: 'urgent', label: 'عاجل', type: 'checkbox', value: true },
      ]);
      expect(JSON.stringify(res.body)).not.toContain('966501234567');
      expect(JSON.stringify(res.body)).not.toContain('secret-customer@example.com');
      expect(await auditRows('ticket.contact_viewed')).toEqual([]);
    });

    it('a completed ticket shows the phone and the WhatsApp link, and every view leaves an audit row', async () => {
      const me = await login();
      const t = await mine(me.staff, { status: 'COMPLETED' });

      const res = await me.get(`/${t.publicCode}`);

      expect(res.body.ticket.customerPhone).toBe('966501234567');
      const url = new URL(res.body.ticket.whatsappUrl);
      expect(url.origin + url.pathname).toBe('https://wa.me/966501234567');
      const text = url.searchParams.get('text');
      expect(text).toContain(t.publicCode);
      expect(text).toContain('فرع');
      expect(text).not.toContain('966501234567');
      expect(JSON.stringify(res.body)).not.toContain('secret-customer@example.com'); // the email never leaves

      expect(await auditRows('ticket.contact_viewed')).toEqual([
        expect.objectContaining({
          actorId: me.staff.id,
          targetType: 'ticket',
          targetId: String(t.id),
        }),
      ]);
      await me.get(`/${t.publicCode}`);
      expect(await auditRows('ticket.contact_viewed')).toHaveLength(2);
    });

    it('a stored phone that is not a Saudi mobile gives no link instead of a broken one', async () => {
      const me = await login();
      const t = await mine(me.staff, { status: 'COMPLETED', customerPhone: '12345' });
      const res = await me.get(`/${t.publicCode}`);
      expect(res.status).toBe(200);
      expect(res.body.ticket.whatsappUrl).toBeNull();
    });
  });

  describe('Start', () => {
    it('the owner starts an assigned ticket: IN_PROGRESS, started_at, one event by the employee', async () => {
      const me = await login();
      const t = await mine(me.staff);

      const res = await me.post(`/${t.publicCode}/start`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ publicCode: t.publicCode, status: 'IN_PROGRESS' });
      const row = await ticketRow(t.id);
      expect(row.status).toBe('IN_PROGRESS');
      expect(row.startedAt).not.toBeNull();
      const events = await eventsOf(t.id);
      expect(events.map((e) => e.type)).toEqual(['started']);
      expect(events[0]).toMatchObject({ actorType: 'EMPLOYEE', actorId: me.staff.id });
    });

    it('starting twice: the second answer is 409 and says the ticket is already in progress', async () => {
      const me = await login();
      const t = await mine(me.staff);
      await me.post(`/${t.publicCode}/start`);

      const res = await me.post(`/${t.publicCode}/start`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TICKET_STATE_CHANGED');
      expect(res.body.error.details).toEqual({ status: 'IN_PROGRESS' });
      expect(await eventTypes(t.id)).toEqual(['started']);
    });

    it('after the deadline it is refused (409 TICKET_DEADLINE_PASSED) even before the sweeper has run', async () => {
      const me = await login();
      const t = await mine(me.staff, {
        paidAt: new Date(Date.now() - 25 * HOUR),
        dueAt: new Date(Date.now() - HOUR),
      });

      const res = await me.post(`/${t.publicCode}/start`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TICKET_DEADLINE_PASSED');
      expect((await ticketRow(t.id)).status).toBe('ASSIGNED');
      expect(await eventTypes(t.id)).toEqual([]);
    });
  });

  describe('Complete', () => {
    const started = (employee, over = {}) => mine(employee, { status: 'IN_PROGRESS', ...over });

    it('the owner completes a started ticket: COMPLETED, completed_at, one event by the employee', async () => {
      const me = await login();
      const t = await started(me.staff);

      const res = await me.post(`/${t.publicCode}/complete`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ publicCode: t.publicCode, status: 'COMPLETED' });
      const row = await ticketRow(t.id);
      expect(row.status).toBe('COMPLETED');
      expect(row.completedAt).not.toBeNull();
      const events = await eventsOf(t.id);
      expect(events.map((e) => e.type)).toEqual(['completed']);
      expect(events[0]).toMatchObject({ actorType: 'EMPLOYEE', actorId: me.staff.id });
    });

    it('Start is required first: completing an ASSIGNED ticket is refused', async () => {
      const me = await login();
      const t = await mine(me.staff);

      const res = await me.post(`/${t.publicCode}/complete`);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TICKET_STATE_CHANGED');
      expect((await ticketRow(t.id)).status).toBe('ASSIGNED');
    });

    it('after the deadline it is refused, and the sweeper then times the ticket out', async () => {
      const me = await login();
      const t = await started(me.staff, {
        paidAt: new Date(Date.now() - 25 * HOUR),
        dueAt: new Date(Date.now() - HOUR),
      });
      await prisma.payment.create({
        data: { ticketId: t.id, amountHalalas: 500, status: 'PAID', paidAt: new Date() },
      });

      const res = await me.post(`/${t.publicCode}/complete`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('TICKET_DEADLINE_PASSED');
      expect((await ticketRow(t.id)).status).toBe('IN_PROGRESS');

      await sweepExpiredTickets();
      expect((await ticketRow(t.id)).status).toBe('REFUND_PENDING');
      expect((await ticketRow(t.id)).completedAt).toBeNull();
    });

    it('two completes at once (a double click): one wins, one event', async () => {
      const me = await login();
      const t = await started(me.staff);

      const results = await Promise.all([
        me.post(`/${t.publicCode}/complete`),
        me.post(`/${t.publicCode}/complete`),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await eventTypes(t.id)).toEqual(['completed']);
    });

    it('frees capacity and hands the next waiting ticket of the branch to the employee (T4.5)', async () => {
      const me = await login({ maxOpenTickets: 1 });
      const t = await started(me.staff);
      const waiting = await createTicket(ctx, { status: 'PAID_UNASSIGNED' });

      expect((await me.post(`/${t.publicCode}/complete`)).status).toBe(200);
      await idle(); // the assignment is requested after the commit and not awaited by the request

      const next = await ticketRow(waiting.id);
      expect(next.status).toBe('ASSIGNED');
      expect(next.employeeId).toBe(me.staff.id);
      expect(await eventTypes(waiting.id)).toEqual(['assigned']);
    });

    it('a failed complete does not trigger assignment', async () => {
      const me = await login({ maxOpenTickets: 1 });
      const t = await mine(me.staff); // ASSIGNED: complete is refused
      const waiting = await createTicket(ctx, { status: 'PAID_UNASSIGNED' });

      expect((await me.post(`/${t.publicCode}/complete`)).status).toBe(409);
      await idle();

      expect((await ticketRow(waiting.id)).status).toBe('PAID_UNASSIGNED');
    });
  });
});
