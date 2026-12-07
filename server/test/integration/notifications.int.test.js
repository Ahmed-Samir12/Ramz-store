import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { markNotified } from '../../src/modules/tickets/notification.service.js';
import * as tickets from '../../src/modules/tickets/tickets.repository.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import {
  auditRows,
  createBranch,
  createCatalog,
  createStaff,
  createTicket,
  eventsOf,
  PASSWORD,
  ticketRow,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

// Routers mounted BEFORE the ones under test carry their own copy of the guards and would hide a missing guard here
// (ADR-023 decision 5, ADR-036). Replace them with empty routers, so every 401/403 below comes from the staff-tickets
// and admin-tickets routers themselves.
vi.mock('../../src/modules/availability/availability.routes.js', async () => {
  const { Router } = await import('express');
  return { presenceRouter: () => Router(), availabilityAdminRouter: () => Router() };
});
vi.mock('../../src/modules/employees/employees.routes.js', async () => {
  const { Router } = await import('express');
  return { employeesAdminRouter: Router() };
});
vi.mock('../../src/modules/catalog-admin/catalog-admin.routes.js', async () => {
  const { Router } = await import('express');
  return { catalogAdminRouter: Router() };
});
vi.mock('../../src/modules/refunds/refunds.routes.js', async () => {
  const { Router } = await import('express');
  return { refundsAdminRouter: () => Router() };
});

const { createApp } = await import('../../src/app.js');

// T5.2 (ADR-012, ADR-039): "mark as notified" through the real app, login, CSRF and Postgres, and the service under
// concurrency. Nothing is mocked except the routers named above.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let app; // fresh per test: the in-memory rate limiters start empty
let ctx;

async function login(over = {}) {
  const staff = await createStaff(ctx, over);
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  const call = (method, path) =>
    session.agent[method](`/api/v1${path}`).set('X-CSRF-Token', session.csrfToken);
  return {
    staff,
    agent: session.agent,
    get: (p) => call('get', p),
    post: (p) => call('post', p).send({}),
  };
}

const completedFor = (employee, over = {}) =>
  createTicket(ctx, { status: 'COMPLETED', employeeId: employee.id, ...over });
const staffPath = (t) => `/staff/tickets/${t.publicCode}/notified`;
const adminPath = (t) => `/admin/tickets/${t.id}/notified`;
const notifiedEvents = async (ticketId) =>
  (await eventsOf(ticketId)).filter((e) => e.type === 'client_notified');

integrationDescribe('mark as notified (T5.2) on a real database', () => {
  beforeEach(async () => {
    await idle();
    await resetDb();
    ctx = await createCatalog();
    app = createApp();
  });

  describe('who may mark', () => {
    it('the employee who completed the ticket: 200, columns, one event without customer data', async () => {
      const me = await login();
      const t = await completedFor(me.staff);

      const res = await me.post(staffPath(t));

      expect(res.status).toBe(200);
      const row = await ticketRow(t.id);
      expect(row.notifiedById).toBe(me.staff.id);
      expect(row.notifiedAt).toBeInstanceOf(Date);
      expect(res.body).toEqual({
        publicCode: t.publicCode,
        notifiedAt: row.notifiedAt.toISOString(),
        notifiedBy: { id: me.staff.id, name: me.staff.fullName },
        alreadyNotified: false,
      });
      const events = await notifiedEvents(t.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ actorType: 'EMPLOYEE', actorId: me.staff.id, data: {} });
      expect(JSON.stringify(res.body)).not.toMatch(/عميل سري|966|secret-customer/);
    });

    it('another employee of the same branch gets 404 and nothing is written', async () => {
      const owner = await login();
      const other = await login();
      const t = await completedFor(owner.staff);

      const res = await other.post(staffPath(t));

      expect(res.status).toBe(404);
      expect((await ticketRow(t.id)).notifiedAt).toBeNull();
      expect(await notifiedEvents(t.id)).toHaveLength(0);
    });

    it('an employee of another branch gets 404', async () => {
      const owner = await login();
      const branch2 = await createBranch('b2');
      const stranger = await login({ branchId: branch2.id });
      const t = await completedFor(owner.staff);

      expect((await stranger.post(staffPath(t))).status).toBe(404);
      expect((await ticketRow(t.id)).notifiedAt).toBeNull();
    });

    it('an unknown code is the same 404', async () => {
      const me = await login();
      const res = await me.post('/staff/tickets/RZ-ZZZZ2345/notified');
      expect(res.status).toBe(404);
    });

    it('an admin marks any completed ticket: event by the admin and an audit row', async () => {
      const owner = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });
      const t = await completedFor(owner);

      const res = await admin.post(adminPath(t));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        notifiedBy: { id: admin.staff.id },
        alreadyNotified: false,
      });
      expect((await ticketRow(t.id)).notifiedById).toBe(admin.staff.id);
      expect((await notifiedEvents(t.id))[0]).toMatchObject({
        actorType: 'ADMIN',
        actorId: admin.staff.id,
      });
      const audit = await auditRows('ticket.notified_marked');
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        actorId: admin.staff.id,
        targetType: 'ticket',
        targetId: String(t.id),
      });
    });

    it('refuses visitors, the wrong role, temporary passwords and requests without CSRF', async () => {
      const owner = await login();
      const t = await completedFor(owner.staff);
      const admin = await login({ role: 'ADMIN' });
      const temp = await login({ mustChangePassword: true });
      const anon = (await import('supertest')).default(app);

      expect((await anon.post(`/api/v1${staffPath(t)}`).send({})).status).toBe(403); // no CSRF token at all
      const csrf = await anon.get('/api/v1/csrf');
      const anonAgent = (await import('supertest')).default.agent(app);
      const token = (await anonAgent.get('/api/v1/csrf')).body.csrfToken;
      expect(csrf.status).toBe(200);
      expect(
        (
          await anonAgent
            .post(`/api/v1${staffPath(t)}`)
            .set('X-CSRF-Token', token)
            .send({})
        ).status,
      ).toBe(401);
      expect(
        (
          await anonAgent
            .post(`/api/v1${adminPath(t)}`)
            .set('X-CSRF-Token', token)
            .send({})
        ).status,
      ).toBe(401);
      expect((await admin.post(staffPath(t))).status).toBe(403); // admins use the admin route
      expect((await owner.post(adminPath(t))).status).toBe(403); // employees never use it
      expect((await temp.post(staffPath(t))).status).toBe(403);
      expect((await owner.agent.post(`/api/v1${staffPath(t)}`).send({})).status).toBe(403); // logged in, no token

      expect((await ticketRow(t.id)).notifiedAt).toBeNull();
      expect(await notifiedEvents(t.id)).toHaveLength(0);
    });
  });

  describe('only completed tickets', () => {
    it.each(['ASSIGNED', 'IN_PROGRESS'])(
      'the owner of an %s ticket gets 409 TICKET_NOT_COMPLETED',
      async (status) => {
        const me = await login();
        const t = await createTicket(ctx, { status, employeeId: me.staff.id });

        const res = await me.post(staffPath(t));

        expect(res.status).toBe(409);
        expect(res.body.error).toMatchObject({ code: 'TICKET_NOT_COMPLETED' });
        expect((await ticketRow(t.id)).notifiedAt).toBeNull();
        expect(await notifiedEvents(t.id)).toHaveLength(0);
      },
    );

    it.each([
      'UNPAID',
      'CANCELLED',
      'PAID_UNASSIGNED',
      'ASSIGNED',
      'IN_PROGRESS',
      'TIMED_OUT',
      'REFUND_PENDING',
      'REFUND_FAILED',
      'REFUNDED',
    ])('an admin gets 409 for a %s ticket and nothing is written', async (status) => {
      const owner = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });
      const needsOwner = ['ASSIGNED', 'IN_PROGRESS'].includes(status);
      const t = await createTicket(ctx, {
        status,
        ...(needsOwner ? { employeeId: owner.id } : {}),
      });

      const res = await admin.post(adminPath(t));

      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'TICKET_NOT_COMPLETED' });
      expect((await ticketRow(t.id)).notifiedAt).toBeNull();
      expect(await notifiedEvents(t.id)).toHaveLength(0);
      expect(await auditRows('ticket.notified_marked')).toHaveLength(0);
    });

    it('an admin gets 404 for an unknown ticket id', async () => {
      const admin = await login({ role: 'ADMIN' });
      expect((await admin.post('/admin/tickets/999999/notified')).status).toBe(404);
    });
  });

  describe('idempotency', () => {
    it('a double click returns the first notification and writes one event', async () => {
      const me = await login();
      const t = await completedFor(me.staff);

      const first = await me.post(staffPath(t));
      const second = await me.post(staffPath(t));

      expect(second.status).toBe(200);
      expect(second.body).toEqual({ ...first.body, alreadyNotified: true });
      expect(await notifiedEvents(t.id)).toHaveLength(1);
    });

    it('an admin after the employee gets the employee’s notification and writes no audit row', async () => {
      const me = await login();
      const admin = await login({ role: 'ADMIN' });
      const t = await completedFor(me.staff);

      const first = await me.post(staffPath(t));
      const res = await admin.post(adminPath(t));

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ...first.body, alreadyNotified: true });
      expect((await ticketRow(t.id)).notifiedById).toBe(me.staff.id);
      expect(await auditRows('ticket.notified_marked')).toHaveLength(0);
    });

    it('concurrent submits over HTTP: one winner, every answer has the same notification', async () => {
      const me = await login();
      const t = await completedFor(me.staff);

      const answers = await Promise.all(Array.from({ length: 10 }, () => me.post(staffPath(t))));

      expect(answers.map((r) => r.status)).toEqual(Array(10).fill(200));
      expect(answers.filter((r) => !r.body.alreadyNotified)).toHaveLength(1);
      expect(new Set(answers.map((r) => r.body.notifiedAt)).size).toBe(1);
      expect(await notifiedEvents(t.id)).toHaveLength(1);
    });

    it('30 rounds of 12 concurrent marks (employee and admin mixed): always exactly one winner', async () => {
      const owner = await createStaff(ctx);
      const admin = await createStaff(ctx, { role: 'ADMIN' });

      for (let round = 0; round < 30; round += 1) {
        const t = await completedFor(owner);
        const calls = Array.from({ length: 12 }, (_, i) =>
          i % 3 === 0
            ? markNotified({ ticketId: t.id, actor: { type: 'ADMIN', id: admin.id } })
            : markNotified({
                ticketId: t.id,
                actor: { type: 'EMPLOYEE', id: owner.id },
                ownerId: owner.id,
              }),
        );
        const answers = await Promise.all(calls);

        const row = await ticketRow(t.id);
        expect(answers.filter((a) => !a.alreadyNotified)).toHaveLength(1);
        for (const a of answers) {
          expect(a.notifiedAt).toBe(row.notifiedAt.toISOString());
          expect(a.notifiedBy.id).toBe(row.notifiedById);
        }
        expect(await notifiedEvents(t.id)).toHaveLength(1);
      }
    }, 60_000);
  });

  describe('the employee ticket page shows who notified', () => {
    it('notifiedAt and notifiedBy appear after marking', async () => {
      const me = await login();
      const t = await completedFor(me.staff);
      expect((await me.get(`/staff/tickets/${t.publicCode}`)).body.ticket).toMatchObject({
        notifiedAt: null,
        notifiedBy: null,
      });

      await me.post(staffPath(t));

      const after = (await me.get(`/staff/tickets/${t.publicCode}`)).body.ticket;
      expect(after.notifiedAt).toEqual(expect.any(String));
      expect(after.notifiedBy).toEqual({ id: me.staff.id, name: me.staff.fullName });
    });
  });

  describe('admin contact view (product decision 2)', () => {
    it('shows phone and WhatsApp link of a completed ticket and audits every view', async () => {
      const owner = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });
      const t = await completedFor(owner);

      const res = await admin.get(`/admin/tickets/${t.id}/contact`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        ticketId: t.id,
        publicCode: t.publicCode,
        customerPhone: '966501234567',
        notifiedAt: null,
        notifiedBy: null,
      });
      expect(new URL(res.body.whatsappUrl).pathname).toBe('/966501234567');
      expect(res.body).not.toHaveProperty('customerEmail');
      await admin.get(`/admin/tickets/${t.id}/contact`);
      const audit = await auditRows('ticket.contact_viewed');
      expect(audit.map((a) => [a.actorId, a.targetId])).toEqual([
        [admin.staff.id, String(t.id)],
        [admin.staff.id, String(t.id)],
      ]);
    });

    it('refuses an open ticket without showing the phone or writing an audit row', async () => {
      const owner = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });
      const t = await createTicket(ctx, { status: 'IN_PROGRESS', employeeId: owner.id });

      const res = await admin.get(`/admin/tickets/${t.id}/contact`);

      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).not.toContain('966501234567');
      expect(await auditRows('ticket.contact_viewed')).toHaveLength(0);
    });

    it('is admin only', async () => {
      const owner = await login();
      const t = await completedFor(owner.staff);
      expect((await owner.get(`/admin/tickets/${t.id}/contact`)).status).toBe(403);
      expect(await auditRows('ticket.contact_viewed')).toHaveLength(0);
    });
  });

  // The service also re-checks (and rolls back), so these call the repository directly: each SQL condition must hold on
  // its own, whatever a future caller does.
  describe('the conditional UPDATE in tickets.repository.js', () => {
    const run = (ticketId, actor, opts) =>
      prisma.$transaction((tx) => tickets.markNotified(tx, ticketId, actor, opts));

    it.each(['ASSIGNED', 'IN_PROGRESS', 'TIMED_OUT', 'REFUNDED', 'CANCELLED'])(
      'moves nothing for a %s ticket',
      async (status) => {
        const owner = await createStaff(ctx);
        const t = await createTicket(ctx, { status, employeeId: owner.id });
        expect(await run(t.id, { type: 'ADMIN', id: owner.id })).toBe(false);
        expect(await run(t.id, { type: 'EMPLOYEE', id: owner.id }, { ownerId: owner.id })).toBe(
          false,
        );
        expect((await ticketRow(t.id)).notifiedAt).toBeNull();
        expect(await notifiedEvents(t.id)).toHaveLength(0);
      },
    );

    it('moves nothing for another owner, and only once for the right one', async () => {
      const owner = await createStaff(ctx);
      const other = await createStaff(ctx);
      const t = await completedFor(owner);
      expect(await run(t.id, { type: 'EMPLOYEE', id: other.id }, { ownerId: other.id })).toBe(
        false,
      );
      expect(await run(t.id, { type: 'EMPLOYEE', id: owner.id }, { ownerId: owner.id })).toBe(true);
      expect(await run(t.id, { type: 'EMPLOYEE', id: owner.id }, { ownerId: owner.id })).toBe(
        false,
      );
      expect(await notifiedEvents(t.id)).toHaveLength(1);
    });
  });

  it('the database refuses half a notification (CHECK tickets_notified_pair)', async () => {
    const t = await createTicket(ctx, { status: 'COMPLETED' });
    await expect(
      prisma.$executeRaw`UPDATE tickets SET notified_at = now() WHERE id = ${t.id}`,
    ).rejects.toThrow();
  });
});
