import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { clearFinished } from '../../src/modules/notifications/email.repository.js';
import { handleResendEvent } from '../../src/modules/notifications/suppression.service.js';
import { deleteOldWebhookEvents } from '../../src/modules/retention/retention.repository.js';
import { runRetention } from '../../src/modules/retention/retention.service.js';
import { anonymizeClosed } from '../../src/modules/tickets/tickets.repository.js';
import { resetDb } from '../helpers/db.js';
import { createCatalog, createTicket } from '../helpers/fixtures.js';

// Review S3 (ADR-042): the data retention job, on real Postgres. Ages are set with the database clock (now() - interval)
// so the test and the SQL agree on "now".

const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

async function ageTicket(id, months) {
  await prisma.$executeRaw`
    UPDATE tickets SET created_at = now() - make_interval(months => ${months}::int) WHERE id = ${id}
  `;
}

async function closedTicket(ctx, status, months, over = {}) {
  const ticket = await createTicket(ctx, {
    status,
    details: {
      fields: [{ name: 'note', label: 'ملاحظة', type: 'text', required: false }],
      values: { note: 'عنوان البيت السري' },
    },
    ...over,
  });
  await ageTicket(ticket.id, months);
  return ticket;
}

const readTicket = (id) =>
  prisma.$queryRaw`
    SELECT customer_name AS name, customer_phone AS phone, customer_email AS email, details,
           idempotency_key AS "idempotencyKey", request_fingerprint AS fingerprint,
           anonymized_at AS "anonymizedAt", status::text AS status, price_halalas AS price
    FROM tickets WHERE id = ${id}
  `.then((rows) => rows[0]);

const removalEvents = (id) =>
  prisma.$queryRaw`
    SELECT actor_type AS "actorType", data FROM ticket_events
    WHERE ticket_id = ${id} AND type = 'customer_data_removed'
  `;

async function outboxRow({ status, days, ticketId = null }) {
  const rows = await prisma.$queryRaw`
    INSERT INTO email_outbox (kind, to_email, ticket_id, template_data, status, sent_at, created_at,
                              provider_message_id)
    VALUES ('BOOKING_CONFIRMED', 'sara@example.com', ${ticketId},
            '{"customerName":"سارة","publicCode":"RZ-ABCD2345"}'::jsonb,
            ${status}::"EmailStatus",
            CASE WHEN ${status} = 'SENT' THEN now() - make_interval(days => ${days}::int) END,
            now() - make_interval(days => ${days}::int),
            ${`msg-${Math.random().toString(36).slice(2)}`})
    RETURNING id, provider_message_id AS "providerMessageId"
  `;
  return rows[0];
}

const readOutbox = (id) =>
  prisma.$queryRaw`
    SELECT to_email AS "toEmail", template_data AS "templateData", status::text AS status
    FROM email_outbox WHERE id = ${id}
  `.then((rows) => rows[0]);

async function webhookEvent(days) {
  const rows = await prisma.$queryRaw`
    INSERT INTO webhook_events (provider, event_id, type, received_at)
    VALUES ('moyasar', ${`evt-${Math.random().toString(36).slice(2)}`}, 'payment_paid',
            now() - make_interval(days => ${days}::int))
    RETURNING id
  `;
  return rows[0].id;
}

integrationDescribe('data retention (review S3, ADR-042)', () => {
  let ctx;

  beforeEach(async () => {
    await resetDb();
    ctx = await createCatalog();
  });

  describe('closed tickets', () => {
    it('removes the customer data of a closed ticket older than the period, and keeps the rest', async () => {
      const ticket = await closedTicket(ctx, 'COMPLETED', 25, {
        idempotencyKey: '7d9b2c1e-4f3a-4b5c-8d6e-1a2b3c4d5e6f',
        requestFingerprint: 'a'.repeat(64),
      });

      expect(await anonymizeClosed(prisma, { months: 24, limit: 100 })).toBe(1);

      const row = await readTicket(ticket.id);
      expect(row).toMatchObject({
        name: '',
        phone: '',
        email: '',
        idempotencyKey: null,
        fingerprint: null,
        status: 'COMPLETED',
        price: 500,
      });
      expect(row.anonymizedAt).toBeInstanceOf(Date);
      // The labels stay (admin text), the answers go.
      expect(row.details).toEqual({
        fields: [{ name: 'note', label: 'ملاحظة', type: 'text', required: false }],
        values: {},
      });
      expect(JSON.stringify(row)).not.toContain('السري');
      expect(await removalEvents(ticket.id)).toEqual([{ actorType: 'SYSTEM', data: {} }]);
    });

    it('anonymizes REFUNDED and CANCELLED tickets too', async () => {
      const refunded = await closedTicket(ctx, 'REFUNDED', 25);
      const cancelled = await closedTicket(ctx, 'CANCELLED', 25);

      expect(await anonymizeClosed(prisma, { months: 24, limit: 100 })).toBe(2);
      expect((await readTicket(refunded.id)).phone).toBe('');
      expect((await readTicket(cancelled.id)).phone).toBe('');
    });

    it('never touches a ticket that is too young, still open, or has money still moving', async () => {
      const young = await closedTicket(ctx, 'COMPLETED', 23);
      const kept = [young];
      for (const status of [
        'UNPAID',
        'PAID_UNASSIGNED',
        'TIMED_OUT',
        'REFUND_PENDING',
        'REFUND_FAILED',
      ]) {
        kept.push(await closedTicket(ctx, status, 30));
      }

      expect(await anonymizeClosed(prisma, { months: 24, limit: 100 })).toBe(0);
      for (const ticket of kept) {
        const row = await readTicket(ticket.id);
        expect(row.phone).toBe('966501234567');
        expect(row.anonymizedAt).toBeNull();
      }
    });

    it('is idempotent: a second run changes nothing and writes no second event', async () => {
      const ticket = await closedTicket(ctx, 'COMPLETED', 25);

      expect(await anonymizeClosed(prisma, { months: 24, limit: 100 })).toBe(1);
      const first = (await readTicket(ticket.id)).anonymizedAt;
      expect(await anonymizeClosed(prisma, { months: 24, limit: 100 })).toBe(0);

      expect((await readTicket(ticket.id)).anonymizedAt).toEqual(first);
      expect(await removalEvents(ticket.id)).toHaveLength(1);
    });

    it('works in bounded batches, oldest first', async () => {
      const oldest = await closedTicket(ctx, 'COMPLETED', 40);
      const middle = await closedTicket(ctx, 'COMPLETED', 30);
      const newest = await closedTicket(ctx, 'COMPLETED', 25);

      expect(await anonymizeClosed(prisma, { months: 24, limit: 2 })).toBe(2);
      expect((await readTicket(oldest.id)).anonymizedAt).not.toBeNull();
      expect((await readTicket(middle.id)).anonymizedAt).not.toBeNull();
      expect((await readTicket(newest.id)).anonymizedAt).toBeNull();
      expect(await anonymizeClosed(prisma, { months: 24, limit: 2 })).toBe(1);
    });

    it('two concurrent runs anonymize each ticket once (SKIP LOCKED, one event each)', async () => {
      const tickets = [];
      for (let i = 0; i < 12; i += 1) tickets.push(await closedTicket(ctx, 'COMPLETED', 25));

      const counts = await Promise.all(
        Array.from({ length: 4 }, () => anonymizeClosed(prisma, { months: 24, limit: 5 })),
      );
      const again = await anonymizeClosed(prisma, { months: 24, limit: 100 });

      expect(counts.reduce((a, b) => a + b, 0) + again).toBe(12);
      for (const ticket of tickets) expect(await removalEvents(ticket.id)).toHaveLength(1);
    });
  });

  describe('finished emails', () => {
    it('blanks the address and template data of finished emails past the period only', async () => {
      const oldSent = await outboxRow({ status: 'SENT', days: 31 });
      const oldFailed = await outboxRow({ status: 'FAILED', days: 31 });
      const youngSent = await outboxRow({ status: 'SENT', days: 29 });
      const oldPending = await outboxRow({ status: 'PENDING', days: 31 });

      expect(await clearFinished({ days: 30, limit: 100 })).toBe(2);

      for (const row of [oldSent, oldFailed]) {
        expect(await readOutbox(row.id)).toMatchObject({ toEmail: '', templateData: {} });
      }
      // The status (delivery history) stays.
      expect((await readOutbox(oldSent.id)).status).toBe('SENT');
      for (const row of [youngSent, oldPending]) {
        expect((await readOutbox(row.id)).toEmail).toBe('sara@example.com');
      }
      expect(await clearFinished({ days: 30, limit: 100 })).toBe(0);
    });

    it('stays inside its batch limit', async () => {
      for (let i = 0; i < 5; i += 1) await outboxRow({ status: 'SENT', days: 31 + i });
      expect(await clearFinished({ days: 30, limit: 2 })).toBe(2);
      expect(await clearFinished({ days: 30, limit: 2 })).toBe(2);
      expect(await clearFinished({ days: 30, limit: 2 })).toBe(1);
    });

    it('a complaint that arrives after the address was removed is answered, not retried forever', async () => {
      const row = await outboxRow({ status: 'SENT', days: 31 });
      await clearFinished({ days: 30, limit: 100 });

      const result = await handleResendEvent({
        eventId: 'msg_late_complaint',
        event: { type: 'email.complained', data: { email_id: row.providerMessageId } },
      });

      expect(result).toBe('address_removed');
      expect(await prisma.emailSuppression.count()).toBe(0);
    });
  });

  describe('webhook dedupe rows', () => {
    it('deletes rows received before the period and keeps younger ones', async () => {
      const old = await webhookEvent(91);
      const young = await webhookEvent(89);

      expect(await deleteOldWebhookEvents({ days: 90, limit: 100 })).toBe(1);

      const ids = (await prisma.webhookEvent.findMany({ select: { id: true } })).map((r) => r.id);
      expect(ids).toEqual([young]);
      expect(ids).not.toContain(old);
    });

    it('stays inside its batch limit', async () => {
      for (let i = 0; i < 5; i += 1) await webhookEvent(91 + i);
      expect(await deleteOldWebhookEvents({ days: 90, limit: 2 })).toBe(2);
      expect(await deleteOldWebhookEvents({ days: 90, limit: 2 })).toBe(2);
      expect(await deleteOldWebhookEvents({ days: 90, limit: 2 })).toBe(1);
    });
  });

  it('runRetention applies the policy to every table and reports counts only', async () => {
    await closedTicket(ctx, 'COMPLETED', 25);
    await closedTicket(ctx, 'COMPLETED', 1);
    await outboxRow({ status: 'SENT', days: 31 });
    await webhookEvent(91);

    expect(await runRetention()).toEqual({ emails: 1, webhookEvents: 1, tickets: 1 });
    expect(await runRetention()).toEqual({ emails: 0, webhookEvents: 0, tickets: 0 });
  });
});
