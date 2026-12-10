import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import {
  eraseCustomerData,
  exportCustomerData,
} from '../../src/modules/privacy/customer-data.service.js';
import { anonymizeOldAgreements } from '../../src/modules/retention/retention.repository.js';
import { resetDb } from '../helpers/db.js';
import {
  auditRows,
  createCatalog,
  createPayment,
  createStaff,
  createTicket,
  eventsOf,
  ticketRow,
} from '../helpers/fixtures.js';

// T8.4 (ADR-055) on real Postgres: a customer's export and erase requests, and agreement retention.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const PHONE = '966501234567'; // createTicket's default
const EMAIL = 'secret-customer@example.com';

const details = {
  fields: [{ name: 'note', label: 'ملاحظة', type: 'text', required: false }],
  values: { note: 'عنوان البيت السري' },
};

let seq = 0;
function agreement(ctx, over = {}) {
  seq += 1;
  return prisma.monthlyAgreement.create({
    data: {
      publicCode: `MP-TEST${String(seq).padStart(4, '0')}`,
      serviceId: ctx.service.id,
      branchId: ctx.branch.id,
      customerName: 'عميل سري',
      customerPhone: PHONE,
      customerEmail: EMAIL,
      status: 'EXPIRED',
      ...over,
    },
  });
}

integrationDescribe('customer data requests (T8.4)', () => {
  let ctx;
  let admin;

  beforeEach(async () => {
    await resetDb();
    ctx = await createCatalog();
    admin = await createStaff(ctx, { role: 'ADMIN' });
  });

  describe('export', () => {
    it('code + phone (any usual format) exports every booking of that phone AND email, with answers', async () => {
      const first = await createTicket(ctx, { status: 'COMPLETED', details });
      await createPayment(first.id);
      await createTicket(ctx, { status: 'PAID_UNASSIGNED' });
      const otherEmail = await createTicket(ctx, { customerEmail: 'someone-else@example.com' });
      await agreement(ctx);

      const data = await exportCustomerData({
        code: first.publicCode.toLowerCase(),
        phone: '050 123 4567',
        staffEmail: admin.email,
      });
      expect(data.customer).toEqual({ phone: PHONE, email: EMAIL });
      expect(data.tickets.map((t) => t.code)).not.toContain(otherEmail.publicCode);
      expect(data.tickets).toHaveLength(2);
      const t = data.tickets.find((x) => x.code === first.publicCode);
      expect(t).toMatchObject({
        name: 'عميل سري',
        priceSar: 5,
        answers: [{ label: 'ملاحظة', value: 'عنوان البيت السري' }],
      });
      expect(t.payments[0]).toMatchObject({ amountSar: 5, status: 'PAID' });
      expect(data.monthlyAgreements).toHaveLength(1);

      const [audit] = await auditRows('customer.data_exported');
      expect(audit).toMatchObject({
        actorId: admin.id,
        targetType: 'ticket',
        targetId: first.publicCode,
      });
    });

    it('a wrong phone and an unknown code get the same answer', async () => {
      const t = await createTicket(ctx);
      for (const [code, phone] of [
        [t.publicCode, '0559999999'],
        ['RZ-ABCD2345', '0501234567'],
        ['not a code', 'not a phone'],
      ]) {
        await expect(
          exportCustomerData({ code, phone, staffEmail: admin.email }),
        ).rejects.toMatchObject({
          code: 'NO_MATCH',
        });
      }
      expect(await auditRows('customer.data_exported')).toEqual([]);
    });

    it('only an active admin may run it', async () => {
      const t = await createTicket(ctx);
      const employee = await createStaff(ctx);
      const inactive = await createStaff(ctx, { role: 'ADMIN', active: false });
      for (const staffEmail of [employee.email, inactive.email, 'nobody@ramz.test']) {
        await expect(
          exportCustomerData({ code: t.publicCode, phone: PHONE, staffEmail }),
        ).rejects.toMatchObject({ code: 'NOT_AN_ADMIN' });
      }
    });
  });

  describe('erase', () => {
    it('without --yes it only says what would happen', async () => {
      const t = await createTicket(ctx, { status: 'COMPLETED', details });
      const result = await eraseCustomerData({
        code: t.publicCode,
        phone: PHONE,
        staffEmail: admin.email,
      });
      expect(result).toMatchObject({ erased: false, tickets: [t.publicCode], blocking: [] });
      expect((await ticketRow(t.id)).customerName).toBe('عميل سري');
      expect(await auditRows('customer.data_erased')).toEqual([]);
    });

    it('is refused while any of the customer’s tickets is open or an agreement runs, and changes nothing', async () => {
      const closed = await createTicket(ctx, { status: 'COMPLETED' });
      const open = await createTicket(ctx, { status: 'REFUND_PENDING' });
      await agreement(ctx, { status: 'ACTIVE' });
      const err = await eraseCustomerData({
        code: closed.publicCode,
        phone: PHONE,
        staffEmail: admin.email,
        confirm: true,
      }).catch((e) => e);
      expect(err.code).toBe('CUSTOMER_HAS_OPEN_RECORDS');
      expect(err.details.blocking).toEqual(
        expect.arrayContaining([`${open.publicCode} REFUND_PENDING`]),
      );
      expect(err.details.blocking.some((b) => b.endsWith('ACTIVE'))).toBe(true);
      expect((await ticketRow(closed.id)).customerName).toBe('عميل سري');
    });

    it('removes the personal data and keeps the money records, with an event and an audit row', async () => {
      const t = await createTicket(ctx, { status: 'REFUNDED', details });
      const payment = await createPayment(t.id, { status: 'REFUNDED' });
      await prisma.$executeRaw`
        INSERT INTO email_outbox (kind, to_email, ticket_id, template_data, status, sent_at)
        VALUES ('BOOKING_CONFIRMED', ${EMAIL}, ${t.id}, '{"customerName":"عميل سري"}'::jsonb, 'SENT', now())`;
      const a = await agreement(ctx, { status: 'CANCELLED' });

      const result = await eraseCustomerData({
        code: t.publicCode,
        phone: PHONE,
        staffEmail: admin.email,
        confirm: true,
      });
      expect(result.erased).toBe(true);

      const row = await ticketRow(t.id);
      expect(row).toMatchObject({
        customerName: '',
        customerPhone: '',
        customerEmail: '',
        status: 'REFUNDED',
      });
      expect(row.details).toEqual({ fields: details.fields, values: {} });
      expect(row.anonymizedAt).toBeInstanceOf(Date);
      expect(row.priceHalalas).toBe(500);
      expect(await prisma.payment.findUnique({ where: { id: payment.id } })).toMatchObject({
        amountHalalas: 500,
        status: 'REFUNDED',
      });
      const [outbox] =
        await prisma.$queryRaw`SELECT to_email, template_data FROM email_outbox WHERE ticket_id = ${t.id}`;
      expect(outbox).toEqual({ to_email: '', template_data: {} });
      expect(await prisma.monthlyAgreement.findUnique({ where: { id: a.id } })).toMatchObject({
        customerName: '',
        customerPhone: '',
        customerEmail: '',
      });
      const removed = (await eventsOf(t.id)).find((e) => e.type === 'customer_data_removed');
      expect(removed).toMatchObject({
        actorType: 'EMPLOYEE',
        actorId: admin.id,
        data: { reason: 'customer_request' },
      });
      expect(await auditRows('customer.data_erased')).toHaveLength(1);

      // Afterwards the code and phone no longer find anything: the data is gone.
      await expect(
        exportCustomerData({ code: t.publicCode, phone: PHONE, staffEmail: admin.email }),
      ).rejects.toMatchObject({ code: 'NO_MATCH' });
    });
  });

  describe('agreement retention (plan decision Q15)', () => {
    it('anonymizes ended agreements after 24 months, never running ones', async () => {
      const old = await agreement(ctx, { status: 'EXPIRED' });
      const running = await agreement(ctx, { status: 'ACTIVE' });
      const recent = await agreement(ctx, { status: 'CANCELLED' });
      await prisma.$executeRaw`
        UPDATE monthly_package_agreements SET created_at = now() - interval '25 months'
        WHERE id IN (${old.id}::uuid, ${running.id}::uuid)`;
      expect(await anonymizeOldAgreements({ months: 24, limit: 100 })).toBe(1);
      const rows = await prisma.monthlyAgreement.findMany({ orderBy: { createdAt: 'asc' } });
      const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
      expect(byId[old.id]).toMatchObject({ customerName: '', customerPhone: '' });
      expect(byId[old.id].anonymizedAt).toBeInstanceOf(Date);
      expect(byId[running.id].customerName).toBe('عميل سري');
      expect(byId[recent.id].customerName).toBe('عميل سري');
    });
  });
});
