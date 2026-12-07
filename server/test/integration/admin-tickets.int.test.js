import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as employeesService from '../../src/modules/employees/employees.service.js';
import { idle, requestAssignment } from '../../src/modules/tickets/assignment.trigger.js';
import { sweepExpiredTickets } from '../../src/modules/tickets/timeout.service.js';
import {
  auditRows,
  createBranch,
  createCatalog,
  createPayment,
  createStaff,
  createTicket,
  eventsOf,
  eventTypes,
  HOUR,
  PASSWORD,
  ticketRow,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

// The admin routers mounted BEFORE the tickets router each carry their own copy of the guards and would answer 401/403
// for /tickets paths, hiding a missing guard here (ADR-023 decision 5). Replace them with empty routers so the guard
// assertions below are about the tickets router alone (proven by removing requireAdmin).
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
vi.mock('../../src/modules/availability/availability.routes.js', async (importOriginal) => {
  const { Router } = await import('express');
  return { ...(await importOriginal()), availabilityAdminRouter: () => Router() };
});

const { createApp } = await import('../../src/app.js');

// T4.8 (ADR-037): admin reassignment, through the real app, the real login, CSRF and Postgres. Nothing is mocked.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let app; // a fresh app per test: its in-memory rate limiters start empty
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

const owned = (employee, over = {}) =>
  createTicket(ctx, { status: 'ASSIGNED', employeeId: employee.id, ...over });

const body = (from, to, over = {}) => ({
  fromEmployeeId: from.id,
  employeeId: to.id,
  reasonCode: 'EMPLOYEE_UNAVAILABLE',
  ...over,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

integrationDescribe('admin reassignment (T4.8) on a real database', () => {
  beforeEach(async () => {
    await idle();
    await resetDb();
    ctx = await createCatalog();
    app = createApp();
  });

  describe('who may use it', () => {
    it('refuses visitors, employees and temporary-password admins on every route', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const t = await owned(a);
      const employee = await login();
      const temp = await login({ role: 'ADMIN', mustChangePassword: true });
      const routes = [
        ['get', '/admin/tickets'],
        ['post', `/admin/tickets/${t.id}/reassign`],
      ];

      for (const [method, path] of routes) {
        const anonymous = await request(app)[method](`/api/v1${path}`).send(body(a, b));
        expect([401, 403], `${method} ${path}`).toContain(anonymous.status);
        expect((await employee[method](path, body(a, b))).status).toBe(403);
        const res = await temp[method](path, body(a, b));
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
      }
      expect((await ticketRow(t.id)).employeeId).toBe(a.id); // nothing moved
    });

    it('a POST without the CSRF token is refused', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const t = await owned(a);
      const admin = await login({ role: 'ADMIN' });
      const res = await admin.session.agent
        .post(`/api/v1/admin/tickets/${t.id}/reassign`)
        .send(body(a, b));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_INVALID');
    });
  });

  describe('input is strict', () => {
    it('rejects bad ids, unknown fields, unknown reasons, a missing note for OTHER, a long or odd note', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const t = await owned(a);
      const admin = await login({ role: 'ADMIN' });
      const path = `/admin/tickets/${t.id}/reassign`;
      const ok = body(a, b);

      for (const bad of ['abc', '1e3', '0', '-1', '99999999999']) {
        expect((await admin.post(`/admin/tickets/${bad}/reassign`, ok)).status, bad).toBe(400);
      }
      const bodies = [
        {},
        { ...ok, employeeId: 'x' },
        { ...ok, employeeId: 0 },
        { ...ok, fromEmployeeId: undefined },
        { ...ok, reasonCode: 'BECAUSE' },
        { ...ok, reasonCode: undefined },
        { ...ok, status: 'COMPLETED' }, // not a field of this request
        { ...ok, dueAt: '2030-01-01T00:00:00Z' }, // the deadline can never be sent
        { ...ok, reasonCode: 'OTHER' }, // OTHER needs a note
        { ...ok, note: 'x'.repeat(201) },
        { ...ok, note: 'line\u0000break' },
        { ...ok, note: '   ' },
      ];
      for (const bad of bodies) expect((await admin.post(path, bad)).status).toBe(400);

      expect((await ticketRow(t.id)).employeeId).toBe(a.id);
      expect(await eventTypes(t.id)).toEqual([]);
    });
  });

  describe('the list', () => {
    it('shows only open tickets with their owner and no customer data', async () => {
      const a = await createStaff(ctx);
      const open = await owned(a, { dueAt: new Date(Date.now() + 2 * HOUR) });
      const inProgress = await owned(a, {
        status: 'IN_PROGRESS',
        dueAt: new Date(Date.now() + HOUR),
      });
      await owned(a, { status: 'COMPLETED' });
      await createTicket(ctx, { status: 'PAID_UNASSIGNED' });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.get('/admin/tickets');

      expect(res.status).toBe(200);
      expect(res.body.tickets.map((x) => x.ticketId)).toEqual([inProgress.id, open.id]);
      expect(res.body.tickets[0]).toMatchObject({
        employeeId: a.id,
        employeeName: a.fullName,
        branchName: 'فرع',
        status: 'IN_PROGRESS',
      });
      expect(Math.abs(new Date(res.body.serverNow).getTime() - Date.now())).toBeLessThan(5000);
      const text = JSON.stringify(res.body);
      for (const secret of ['عميل سري', '966501234567', 'secret-customer@example.com']) {
        expect(text).not.toContain(secret);
      }
    });
  });

  describe('email problem flag (T5.6)', () => {
    it('flags a ticket whose address is suppressed (any case), never showing the address', async () => {
      const a = await createStaff(ctx);
      const bounced = await owned(a, { customerEmail: 'Bounced@Example.com' });
      const fine = await owned(a, {
        customerEmail: 'fine@example.com',
        dueAt: new Date(Date.now() + 3 * HOUR),
      });
      await prisma.emailSuppression.create({
        data: { email: 'bounced@example.com', reason: 'BOUNCED', ticketId: bounced.id },
      });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.get('/admin/tickets');

      expect(res.status).toBe(200);
      const byId = Object.fromEntries(res.body.tickets.map((x) => [x.ticketId, x]));
      expect(byId[bounced.id].emailProblem).toBe('BOUNCED');
      expect(byId[fine.id].emailProblem).toBeNull();
      expect(JSON.stringify(res.body)).not.toMatch(/example.com/i);
    });
  });

  describe('moving a ticket', () => {
    it('ASSIGNED -> another employee: the deadline is untouched, with event and audit', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const t = await owned(a);
      const before = await ticketRow(t.id);
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(
        `/admin/tickets/${t.id}/reassign`,
        body(a, b, { reasonCode: 'OTHER', note: 'الموظف في إجازة' }),
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ticketId: t.id,
        status: 'ASSIGNED',
        employeeId: b.id,
        wasInProgress: false,
        targetOverCapacity: false,
      });
      const after = await ticketRow(t.id);
      expect(after.status).toBe('ASSIGNED');
      expect(after.employeeId).toBe(b.id);
      expect(after.dueAt.getTime()).toBe(before.dueAt.getTime()); // THE rule: the deadline never moves
      expect(after.paidAt.getTime()).toBe(before.paidAt.getTime());
      expect(after.assignedAt.getTime()).toBeGreaterThan(before.assignedAt.getTime());

      const events = await eventsOf(t.id);
      expect(events.map((e) => e.type)).toEqual(['reassigned']);
      expect(events[0]).toMatchObject({ actorType: 'ADMIN', actorId: admin.staff.id });
      expect(events[0].data).toEqual({
        fromEmployeeId: a.id,
        toEmployeeId: b.id,
        reasonCode: 'OTHER',
        note: 'الموظف في إجازة',
        wasInProgress: false,
      });
      expect(await auditRows('ticket.reassign')).toEqual([
        expect.objectContaining({
          actorId: admin.staff.id,
          targetType: 'ticket',
          targetId: String(t.id),
        }),
      ]);
    });

    it('IN_PROGRESS goes back to ASSIGNED: the new employee starts it, the old one no longer can', async () => {
      const a = await login();
      const b = await login();
      const t = await owned(a.staff, { status: 'IN_PROGRESS' });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${t.id}/reassign`, body(a.staff, b.staff));

      expect(res.body.wasInProgress).toBe(true);
      const row = await ticketRow(t.id);
      expect(row).toMatchObject({ status: 'ASSIGNED', employeeId: b.staff.id, startedAt: null });

      const stale = await a.session.agent
        .post(`/api/v1/staff/tickets/${t.publicCode}/start`)
        .set('X-CSRF-Token', a.session.csrfToken)
        .send({});
      expect(stale.status).toBe(404); // not theirs any more
      const start = await b.session.agent
        .post(`/api/v1/staff/tickets/${t.publicCode}/start`)
        .set('X-CSRF-Token', b.session.csrfToken)
        .send({});
      expect(start.status).toBe(200);
      expect((await ticketRow(t.id)).status).toBe('IN_PROGRESS');
    });

    it('a target at capacity is allowed, and the answer says so', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx, { maxOpenTickets: 1 });
      await owned(b); // b is full
      const t = await owned(a);
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${t.id}/reassign`, body(a, b));

      expect(res.status).toBe(200);
      expect(res.body.targetOverCapacity).toBe(true);
      expect((await ticketRow(t.id)).employeeId).toBe(b.id);
    });

    it('the old owner has free capacity afterwards: a waiting ticket is assigned to them', async () => {
      const a = await createStaff(ctx, { maxOpenTickets: 1 });
      const b = await createStaff(ctx);
      const t = await owned(a); // a is full
      const waiting = await createTicket(ctx, { status: 'PAID_UNASSIGNED' });
      const admin = await login({ role: 'ADMIN' });

      expect((await admin.post(`/admin/tickets/${t.id}/reassign`, body(a, b))).status).toBe(200);
      await idle();

      // b now has 1, a has 0: the waiting ticket goes to the less loaded one (a)
      expect(await ticketRow(waiting.id)).toMatchObject({ status: 'ASSIGNED', employeeId: a.id });
    });
  });

  describe('what is refused (and nothing changes)', () => {
    async function refused(setup, expectedCode, expectedStatus = 409) {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const { ticket, target = b, from = a } = await setup({ a, b });
      const before = await ticketRow(ticket.id);
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${ticket.id}/reassign`, body(from, target));

      expect(res.status).toBe(expectedStatus);
      expect(res.body.error.code).toBe(expectedCode);
      expect(await ticketRow(ticket.id)).toEqual(before);
      expect(await eventTypes(ticket.id)).toEqual([]);
      expect(await auditRows('ticket.reassign')).toEqual([]);
    }

    it('a target of another branch', () =>
      refused(async ({ a }) => {
        const other = await createBranch('b2');
        const foreign = await prisma.employee.create({
          data: {
            email: 'foreign@ramz.test',
            fullName: 'x',
            passwordHash: 'x',
            role: 'EMPLOYEE',
            branchId: other.id,
          },
        });
        return { ticket: await owned(a), target: foreign };
      }, 'TARGET_NOT_ELIGIBLE'));

    it('an inactive target', () =>
      refused(async ({ a }) => {
        const gone = await createStaff(ctx, { active: false });
        return { ticket: await owned(a), target: gone };
      }, 'TARGET_NOT_ELIGIBLE'));

    it('an admin account as target', () =>
      refused(async ({ a }) => {
        const boss = await createStaff(ctx, { role: 'ADMIN' });
        return { ticket: await owned(a), target: boss };
      }, 'TARGET_NOT_ELIGIBLE'));

    it('a target that does not exist (the same answer as a foreign one)', () =>
      refused(
        async ({ a }) => ({ ticket: await owned(a), target: { id: 987654 } }),
        'TARGET_NOT_ELIGIBLE',
      ));

    it('the current owner as target', () =>
      refused(async ({ a }) => ({ ticket: await owned(a), target: a }), 'TARGET_IS_CURRENT_OWNER'));

    it('a screen that is out of date (the ticket belongs to someone else now)', () =>
      refused(async ({ a, b }) => {
        const third = await createStaff(ctx);
        return { ticket: await owned(b), from: a, target: third };
      }, 'TICKET_STATE_CHANGED'));

    it.each(['PAID_UNASSIGNED', 'COMPLETED', 'TIMED_OUT', 'REFUND_PENDING', 'UNPAID', 'CANCELLED'])(
      'a ticket that is %s',
      (status) =>
        refused(async ({ a }) => {
          const owner = ['PAID_UNASSIGNED', 'UNPAID', 'CANCELLED'].includes(status)
            ? {}
            : { employeeId: a.id };
          return { ticket: await createTicket(ctx, { status, ...owner }) };
        }, 'TICKET_NOT_REASSIGNABLE'),
    );

    it('a ticket past its deadline (the sweeper owns it), even before the sweeper has run', () =>
      refused(
        async ({ a }) => ({
          ticket: await owned(a, {
            paidAt: new Date(Date.now() - 25 * HOUR),
            dueAt: new Date(Date.now() - HOUR),
          }),
        }),
        'TICKET_DEADLINE_PASSED',
      ));

    it('a branch that was switched off', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const t = await owned(a);
      await prisma.branch.update({ where: { id: ctx.branch.id }, data: { active: false } });
      const admin = await login({ role: 'ADMIN' });

      const res = await admin.post(`/admin/tickets/${t.id}/reassign`, body(a, b));

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('BRANCH_INACTIVE');
      expect((await ticketRow(t.id)).employeeId).toBe(a.id);
    });

    it('a ticket that does not exist', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });
      expect((await admin.post('/admin/tickets/424242/reassign', body(a, b))).status).toBe(404);
    });
  });

  describe('races', () => {
    it('two admins at once: exactly one wins, one event, one audit row', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const c = await createStaff(ctx);
      const t = await owned(a);
      const one = await login({ role: 'ADMIN' });
      const two = await login({ role: 'ADMIN' });

      const results = await Promise.all([
        one.post(`/admin/tickets/${t.id}/reassign`, body(a, b)),
        two.post(`/admin/tickets/${t.id}/reassign`, body(a, c)),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const loser = results.find((r) => r.status === 409);
      expect(loser.body.error.code).toBe('TICKET_STATE_CHANGED');
      const winnerTarget = results[0].status === 200 ? b : c;
      expect((await ticketRow(t.id)).employeeId).toBe(winnerTarget.id);
      expect(await eventTypes(t.id)).toEqual(['reassigned']);
      expect(await auditRows('ticket.reassign')).toHaveLength(1);
    });

    it('reassign against complete at the same instant, 30 times: one outcome, never both', async () => {
      const a = await login();
      const b = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });
      const tally = { reassigned: 0, completed: 0 };

      for (let i = 0; i < 30; i += 1) {
        const t = await owned(a.staff, { status: 'IN_PROGRESS' });
        const [moved, done] = await Promise.all([
          admin.post(`/admin/tickets/${t.id}/reassign`, body(a.staff, b)),
          a.session.agent
            .post(`/api/v1/staff/tickets/${t.publicCode}/complete`)
            .set('X-CSRF-Token', a.session.csrfToken)
            .send({}),
        ]);

        const row = await ticketRow(t.id);
        const types = await eventTypes(t.id);
        // Exactly one of them wins, and the other is refused cleanly (never a 500).
        expect(
          [moved.status, done.status].filter((s) => s === 200),
          `iteration ${i}`,
        ).toHaveLength(1);
        if (moved.status === 200) {
          tally.reassigned += 1;
          expect(done.status).toBe(404); // the ticket is not theirs any more
          expect(row).toMatchObject({ status: 'ASSIGNED', employeeId: b.id, completedAt: null });
          expect(types).toEqual(['reassigned']);
        } else {
          tally.completed += 1;
          expect(done.status).toBe(200);
          expect(moved.status).toBe(409);
          expect(row).toMatchObject({ status: 'COMPLETED', employeeId: a.staff.id });
          expect(types).toEqual(['completed']);
        }
      }
      expect(tally.reassigned + tally.completed).toBe(30);
    }, 60_000);

    it('reassign against the sweeper around the deadline, 20 times: consistent history, always timed out in the end', async () => {
      const a = await createStaff(ctx);
      const b = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });

      for (let i = 0; i < 20; i += 1) {
        const due = new Date(Date.now() + 250);
        const t = await owned(a, {
          status: 'IN_PROGRESS',
          paidAt: new Date(due.getTime() - 24 * HOUR),
          dueAt: due,
        });
        await createPayment(t.id);

        await sleep(Math.max(0, due.getTime() - Date.now() - Math.floor(Math.random() * 40)));
        const [moved] = await Promise.all([
          admin.post(`/admin/tickets/${t.id}/reassign`, body(a, b)),
          sweepExpiredTickets(),
        ]);
        expect([200, 409], `iteration ${i}`).toContain(moved.status);

        // Whatever happened, the ticket is timed out by the next sweep: a reassignment never saves it.
        await sleep(Math.max(0, due.getTime() - Date.now() + 20));
        await sweepExpiredTickets();

        const row = await ticketRow(t.id);
        const events = await eventsOf(t.id);
        const types = events.map((e) => e.type);
        expect(row.status, `iteration ${i}`).toBe('REFUND_PENDING');
        expect(row.completedAt).toBeNull();
        expect(types.filter((x) => x === 'timed_out')).toHaveLength(1);
        expect(row.dueAt.getTime()).toBe(due.getTime()); // never moved
        const timedOut = events.find((e) => e.type === 'timed_out');
        if (types.includes('reassigned')) {
          expect(moved.status).toBe(200);
          expect(types.indexOf('reassigned')).toBeLessThan(types.indexOf('timed_out'));
          expect(timedOut.data.employeeId).toBe(b.id); // the note names the employee AT THAT MOMENT
        } else {
          expect(timedOut.data.employeeId).toBe(a.id);
        }
      }
    }, 60_000);

    it('reassign against the deactivation of the target, 20 times: an inactive employee never holds a ticket', async () => {
      const a = await createStaff(ctx);
      const admin = await login({ role: 'ADMIN' });

      for (let i = 0; i < 20; i += 1) {
        const b = await createStaff(ctx);
        const t = await owned(a);

        const [moved, deactivation] = await Promise.allSettled([
          admin.post(`/admin/tickets/${t.id}/reassign`, body(a, b)),
          employeesService.deactivateEmployee(admin.staff.id, b.id),
        ]);

        const target = await prisma.employee.findUniqueOrThrow({ where: { id: b.id } });
        const open = await prisma.ticket.count({
          where: { employeeId: b.id, status: { in: ['ASSIGNED', 'IN_PROGRESS'] } },
        });
        expect(target.active === false && open > 0, `iteration ${i}`).toBe(false);
        if (moved.value.status === 200) {
          expect(deactivation.status).toBe('rejected'); // it saw the new open ticket and refused
          expect(target.active).toBe(true);
        } else {
          expect(moved.value.body.error.code).toBe('TARGET_NOT_ELIGIBLE');
          expect(target.active).toBe(false);
          expect((await ticketRow(t.id)).employeeId).toBe(a.id);
        }
      }
    }, 60_000);

    it('reassign against automatic assignment of the same branch, 20 times: no deadlock, no 500', async () => {
      const a = await createStaff(ctx, { maxOpenTickets: 20 });
      const b = await createStaff(ctx, { maxOpenTickets: 20 });
      await createStaff(ctx, { maxOpenTickets: 20 }); // an idle employee that automatic assignment can use
      const admin = await login({ role: 'ADMIN' });

      for (let i = 0; i < 20; i += 1) {
        const t = await owned(a);
        await createTicket(ctx, { status: 'PAID_UNASSIGNED' });

        const [moved] = await Promise.all([
          admin.post(`/admin/tickets/${t.id}/reassign`, body(a, b)),
          requestAssignment(ctx.branch.id),
        ]);

        expect(moved.status, `iteration ${i}`).toBe(200);
        expect((await ticketRow(t.id)).employeeId).toBe(b.id);
      }
      await idle();
      expect(await prisma.ticket.count({ where: { status: 'PAID_UNASSIGNED' } })).toBe(0);
    }, 60_000);
  });
});
