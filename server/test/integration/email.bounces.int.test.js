import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../../src/config.js';
import { prisma } from '../../src/database/prisma.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import {
  auditRows,
  createCatalog,
  createStaff,
  createTicket,
  PASSWORD,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

// Every admin router mounted before the email router carries its own guards and would hide a missing one here.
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
vi.mock('../../src/modules/tickets/admin-tickets.routes.js', async () => {
  const { Router } = await import('express');
  return { ticketsAdminRouter: () => Router() };
});
const fake = vi.hoisted(() => ({ calls: [] }));
vi.mock('../../src/modules/notifications/email.provider.js', async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    sendEmail: async (msg) => {
      fake.calls.push(msg);
      return { id: `re_${fake.calls.length}` };
    },
  };
});

const { createApp } = await import('../../src/app.js');
const { runEmailWorker } = await import('../../src/modules/notifications/email.service.js');

// T5.5 (ADR-041): the signed Resend webhook, suppression, the worker skipping suppressed addresses, and the admin
// "email problems" view, through the real app and Postgres. The provider and Resend itself are faked.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const SECRET = 'whsec_' + Buffer.from('test-signing-secret-32-bytes-long!').toString('base64');
let app;
let ctx;
let seq = 0;

function signed(body, { secret = SECRET, id, timestamp } = {}) {
  seq += 1;
  const raw = JSON.stringify(body);
  const svixId = id ?? `msg_test${seq}`;
  const ts = timestamp ?? String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.slice(6), 'base64');
  const sig = createHmac('sha256', key).update(`${svixId}.${ts}.${raw}`).digest('base64');
  return request(app)
    .post('/webhooks/resend')
    .set('Content-Type', 'application/json')
    .set('svix-id', svixId)
    .set('svix-timestamp', ts)
    .set('svix-signature', `v1,${sig}`)
    .send(raw);
}
const bounced = (emailId, type = 'Permanent') => ({
  type: 'email.bounced',
  created_at: new Date().toISOString(),
  data: {
    email_id: emailId,
    to: ['someone-else@example.com'],
    bounce: type === null ? { subType: 'General' } : { type, subType: 'General' },
  },
});
const complained = (emailId) => ({ type: 'email.complained', data: { email_id: emailId } });

// A ticket and its SENT confirmation, as the worker leaves them.
async function sentEmailFor(over = {}) {
  const ticket = await createTicket(ctx, { status: 'PAID_UNASSIGNED', ...over });
  seq += 1;
  const row = await prisma.emailOutbox.create({
    data: {
      kind: 'BOOKING_CONFIRMED',
      toEmail: ticket.customerEmail,
      ticketId: ticket.id,
      templateData: {},
      status: 'SENT',
      sentAt: new Date(),
      attempts: 1,
      providerMessageId: `4ef9a417-0000-4d39-ad75-${String(seq).padStart(12, '0')}`,
    },
  });
  return { ticket, row };
}
const suppressions = () => prisma.emailSuppression.findMany({ orderBy: { email: 'asc' } });

async function adminLogin(over = {}) {
  const staff = await createStaff(ctx, { role: 'ADMIN', ...over });
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  return {
    staff,
    get: (p) => session.agent.get(`/api/v1${p}`).set('X-CSRF-Token', session.csrfToken),
  };
}

integrationDescribe('Resend bounces and complaints (T5.5) on a real database', () => {
  beforeEach(async () => {
    await idle();
    await resetDb();
    ctx = await createCatalog();
    app = createApp();
    fake.calls.length = 0;
    config.email.webhookSecret = SECRET;
  });
  afterEach(() => {
    config.email.webhookSecret = null;
  });

  describe('the webhook', () => {
    it('a permanent bounce suppresses OUR address for the message (not the payload one)', async () => {
      const { ticket, row } = await sentEmailFor({ customerEmail: 'Sara.K@Example.com' });
      const res = await signed(bounced(row.providerMessageId));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ received: true });
      const [s] = await suppressions();
      expect(s).toMatchObject({
        email: 'sara.k@example.com',
        reason: 'BOUNCED',
        ticketId: ticket.id,
        providerMessageId: row.providerMessageId,
      });
      expect(await prisma.emailSuppression.count()).toBe(1);
    });

    it('the bounce type is compared without case (the docs spell it both ways)', async () => {
      const { row } = await sentEmailFor();
      expect((await signed(bounced(row.providerMessageId, 'permanent'))).status).toBe(200);
      expect((await suppressions())[0].reason).toBe('BOUNCED');
    });

    it('a complaint suppresses', async () => {
      const { row } = await sentEmailFor();
      expect((await signed(complained(row.providerMessageId))).status).toBe(200);
      expect((await suppressions())[0].reason).toBe('COMPLAINED');
    });

    it.each(['Transient', 'Undetermined', 'Permanently', null])(
      'a %s bounce keeps the address',
      async (type) => {
        const { row } = await sentEmailFor();
        expect((await signed(bounced(row.providerMessageId, type))).status).toBe(200);
        expect(await suppressions()).toEqual([]);
      },
    );

    it('an event about an email we did not send changes nothing', async () => {
      await sentEmailFor();
      expect((await signed(bounced('11111111-2222-3333-4444-555555555555'))).status).toBe(200);
      expect(await suppressions()).toEqual([]);
    });

    it('other event types are answered and ignored', async () => {
      const { row } = await sentEmailFor();
      const res = await signed({
        type: 'email.delivered',
        data: { email_id: row.providerMessageId },
      });
      expect(res.status).toBe(200);
      expect(await suppressions()).toEqual([]);
    });

    it('a redelivery (same svix-id) is handled once', async () => {
      const { row } = await sentEmailFor();
      for (let i = 0; i < 3; i += 1) {
        expect((await signed(bounced(row.providerMessageId), { id: 'msg_same' })).status).toBe(200);
      }
      expect(
        await prisma.webhookEvent.count({ where: { provider: 'resend', eventId: 'msg_same' } }),
      ).toBe(1);
      expect(await prisma.emailSuppression.count()).toBe(1);
    });

    it('refuses a bad signature, an old timestamp, missing headers and a missing secret: 401, no change', async () => {
      const { row } = await sentEmailFor();
      const event = bounced(row.providerMessageId);
      const other = 'whsec_' + Buffer.from('another-secret-another-secret!!').toString('base64');
      const old = String(Math.floor(Date.now() / 1000) - 600);
      expect((await signed(event, { secret: other })).status).toBe(401);
      expect((await signed(event, { timestamp: old })).status).toBe(401);
      expect(
        (
          await request(app)
            .post('/webhooks/resend')
            .set('Content-Type', 'application/json')
            .send(event)
        ).status,
      ).toBe(401);
      // A body changed after signing.
      const tampered = await signed(event).send(JSON.stringify(complained(row.providerMessageId)));
      expect(tampered.status).toBe(401);
      config.email.webhookSecret = null;
      expect((await signed(event)).status).toBe(401);
      expect(await suppressions()).toEqual([]);
      expect(await prisma.webhookEvent.count()).toBe(0);
    });

    it('a signed body we do not understand is a 400 that does not echo it', async () => {
      const res = await signed({ type: 'email.bounced', data: { email_id: 'x y <script>' } });
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toContain('script');
    });

    it('needs no CSRF token and no session (server to server)', async () => {
      const { row } = await sentEmailFor();
      const res = await signed(bounced(row.providerMessageId));
      expect(res.status).toBe(200);
      expect(res.headers['set-cookie']).toBeUndefined();
    });
  });

  describe('the worker', () => {
    it('does not email a suppressed address (any case), and still emails others', async () => {
      const { row } = await sentEmailFor({ customerEmail: 'bounced@example.com' });
      await signed(bounced(row.providerMessageId));
      const blocked = await prisma.emailOutbox.create({
        data: {
          kind: 'TICKET_TIMED_OUT',
          toEmail: 'BOUNCED@example.com',
          templateData: {
            customerName: 'س',
            publicCode: 'RZ-ABCD2345',
            serviceName: 'خ',
            branchName: 'ف',
            amountHalalas: 500,
          },
        },
      });
      const ok = await prisma.emailOutbox.create({
        data: { ...blocked, id: undefined, toEmail: 'fine@example.com', kind: 'TICKET_REFUNDED' },
      });
      expect(await runEmailWorker()).toMatchObject({ failed: 1, sent: 1 });
      expect(await prisma.emailOutbox.findUnique({ where: { id: blocked.id } })).toMatchObject({
        status: 'FAILED',
        lastErrorCode: 'SUPPRESSED',
      });
      expect((await prisma.emailOutbox.findUnique({ where: { id: ok.id } })).status).toBe('SENT');
      expect(fake.calls.map((m) => m.to)).toEqual(['fine@example.com']);
    });
  });

  describe('admin email problems', () => {
    it('lists problems with masked addresses only', async () => {
      const { ticket, row } = await sentEmailFor({ customerEmail: 'sara.k@example.com' });
      await signed(bounced(row.providerMessageId));
      const admin = await adminLogin();
      const res = await admin.get('/admin/email-problems');
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([
        expect.objectContaining({
          maskedEmail: 's***@example.com',
          reason: 'BOUNCED',
          ticketId: ticket.id,
          publicCode: ticket.publicCode,
        }),
      ]);
      expect(JSON.stringify(res.body)).not.toContain('sara.k');
      expect(await auditRows('ticket.email_viewed')).toEqual([]);
    });

    it('reveals the full address of a suppressed ticket, audited', async () => {
      const { ticket, row } = await sentEmailFor({ customerEmail: 'Sara.K@example.com' });
      await signed(bounced(row.providerMessageId));
      const admin = await adminLogin();
      const res = await admin.get(`/admin/tickets/${ticket.id}/email`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ticketId: ticket.id,
        publicCode: ticket.publicCode,
        email: 'Sara.K@example.com',
        reason: 'BOUNCED',
      });
      expect(await auditRows('ticket.email_viewed')).toEqual([
        expect.objectContaining({
          actorId: admin.staff.id,
          action: 'ticket.email_viewed',
          targetType: 'ticket',
          targetId: String(ticket.id),
        }),
      ]);
    });

    it('does not reveal an address that has no problem (404, no audit)', async () => {
      const { ticket } = await sentEmailFor();
      const admin = await adminLogin();
      expect((await admin.get(`/admin/tickets/${ticket.id}/email`)).status).toBe(404);
      expect((await admin.get('/admin/tickets/999999/email')).status).toBe(404);
      expect(await auditRows('ticket.email_viewed')).toEqual([]);
    });

    it('refuses employees, anonymous users and bad input', async () => {
      const { ticket } = await sentEmailFor();
      expect((await request(app).get('/api/v1/admin/email-problems')).status).toBe(401);
      expect((await request(app).get(`/api/v1/admin/tickets/${ticket.id}/email`)).status).toBe(401);
      const employee = await createStaff(ctx);
      const s = await loginAs(app, employee.email, PASSWORD);
      expect((await s.agent.get('/api/v1/admin/email-problems')).status).toBe(403);
      expect((await s.agent.get(`/api/v1/admin/tickets/${ticket.id}/email`)).status).toBe(403);
      const admin = await adminLogin();
      expect((await admin.get('/admin/email-problems?limit=1000')).status).toBe(400);
      expect((await admin.get('/admin/email-problems?x=1')).status).toBe(400);
      expect((await admin.get('/admin/tickets/abc/email')).status).toBe(400);
    });
  });
});
