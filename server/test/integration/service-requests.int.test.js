import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import {
  eraseCustomerData,
  exportCustomerData,
} from '../../src/modules/privacy/customer-data.service.js';
import { anonymizeOld } from '../../src/modules/service-requests/service-requests.repository.js';
import { catalogVersion } from '../../src/shared/catalog-cache.js';
import {
  auditRows,
  createCatalog,
  createServiceRequest,
  createStaff,
  createTicket,
  PASSWORD,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

const { createApp } = await import('../../src/app.js');

// ADR-066: customer service requests through the real app (CSRF, validation, limits, guards) on real Postgres.
// Nothing is mocked: the transaction, the row lock, the unique index and the CHECK constraints are the real ones.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let app; // fresh per test: the in-memory rate limiters start empty
let ctx;

const PHONE_TYPED = '05 0123 4567';
const PHONE_STORED = '966501234567';

const body = (over = {}) => ({
  groupSlug: 'g', // createCatalog's group
  fullName: 'سارة العميلة',
  phone: PHONE_TYPED,
  requestedName: 'تجديد رخصة القيادة',
  description: 'أحتاج مساعدة في تجديد رخصة القيادة المنتهية.',
  ...over,
});

async function visitor() {
  const agent = request.agent(app);
  const { body: csrf } = await agent.get('/api/v1/csrf');
  return {
    submit: (payload, key = randomUUID()) =>
      agent
        .post('/api/v1/service-requests')
        .set('X-CSRF-Token', csrf.csrfToken)
        .set('Idempotency-Key', key)
        .send(payload),
    agent,
    csrf: csrf.csrfToken,
  };
}

// For tests that send many bodies: each attempt gets a fresh app, so the per-IP limiter (5 per hour, every attempt
// counts) does not answer 429 before the validation under test runs. The limiter itself is tested on its own.
async function attempt(payload, key) {
  app = createApp();
  return (await visitor()).submit(payload, key);
}

async function staff(role) {
  const row = await createStaff(ctx, { role });
  const session = await loginAs(app, row.email, PASSWORD);
  expect(session.res.status).toBe(200);
  return {
    row,
    get: (p) => session.agent.get(`/api/v1/admin${p}`),
    post: (p, payload) =>
      session.agent.post(`/api/v1/admin${p}`).set('X-CSRF-Token', session.csrfToken).send(payload),
  };
}

const serviceBody = (over = {}) => ({
  serviceGroupId: ctx.service.serviceGroupId,
  slug: 'driving-licence-renewal',
  nameAr: 'تجديد رخصة القيادة',
  descriptionAr: 'نساعدك في تجديد رخصة القيادة.',
  pricingModel: 'FIXED',
  price: '75',
  formSchema: {
    fields: [{ name: 'notes', label: 'ملاحظات', type: 'text', required: false, maxLength: 200 }],
  },
  ...over,
});

const countServices = () => prisma.service.count();

integrationDescribe('customer service requests (ADR-066)', () => {
  beforeEach(async () => {
    await resetDb();
    app = createApp();
    ctx = await createCatalog();
  });

  describe('public submission', () => {
    it('stores a PENDING request with the normalized phone and answers an opaque reference only', async () => {
      const v = await visitor();
      const res = await v.submit(body());
      expect(res.status).toBe(201);
      expect(Object.keys(res.body)).toEqual(['request']);
      expect(Object.keys(res.body.request)).toEqual(['reference']);
      expect(res.body.request.reference).toMatch(/^SR-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(PHONE_STORED);
      expect(text).not.toContain('0123');
      expect(text).not.toMatch(/"id"|Id"/);

      const row = await prisma.serviceRequest.findUniqueOrThrow({
        where: { publicRef: res.body.request.reference },
      });
      expect(row).toMatchObject({
        status: 'PENDING',
        source: 'WEBSITE',
        customerPhone: PHONE_STORED,
        serviceGroupId: ctx.service.serviceGroupId,
        createdServiceId: null,
      });
      // Not a booking: no ticket, payment or payment intent anywhere.
      expect(await prisma.ticket.count()).toBe(0);
      expect(await prisma.payment.count()).toBe(0);
    });

    it('accepts Arabic-Indic digits and +966 spellings, refuses a non-Saudi or landline number', async () => {
      expect((await attempt(body({ phone: '٠٥٠١٢٣٤٥٦٧', requestedName: 'خدمة أ' }))).status).toBe(
        201,
      );
      expect(
        (await attempt(body({ phone: '+966501234567', requestedName: 'خدمة ب' }))).status,
      ).toBe(201);
      for (const phone of ['0112345678', '+201001234567', '05012', 'abc', '']) {
        const res = await attempt(body({ phone, requestedName: 'خدمة ج' }));
        expect(res.status, phone).toBe(400);
        expect(res.body.error.details[0].path).toBe('phone');
      }
    });

    it('refuses an unknown, inactive or hidden-category group with one answer', async () => {
      const v = await visitor();
      const unknown = await v.submit(body({ groupSlug: 'nope' }));
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.details[0]).toMatchObject({
        path: 'groupSlug',
        message: 'invalid_group',
      });

      await prisma.serviceGroup.update({
        where: { id: ctx.service.serviceGroupId },
        data: { active: false },
      });
      expect((await v.submit(body())).body.error.details[0].message).toBe('invalid_group');

      await prisma.serviceGroup.update({
        where: { id: ctx.service.serviceGroupId },
        data: { active: true },
      });
      await prisma.category.updateMany({ data: { active: false } });
      expect((await v.submit(body())).body.error.details[0].message).toBe('invalid_group');
      expect(await prisma.serviceRequest.count()).toBe(0);
    });

    it('refuses missing, too long and unexpected fields (status, source, price, ids, email, branch, files)', async () => {
      for (const field of ['fullName', 'phone', 'requestedName', 'description', 'groupSlug']) {
        const { [field]: _gone, ...rest } = body();
        expect((await attempt(rest)).status, field).toBe(400);
      }
      expect((await attempt(body({ description: 'قصير' }))).status).toBe(400);
      expect((await attempt(body({ description: 'ا'.repeat(1001) }))).status).toBe(400);
      expect((await attempt(body({ requestedName: 'ا'.repeat(121) }))).status).toBe(400);
      expect((await attempt(body({ fullName: 'ا'.repeat(81) }))).status).toBe(400);
      for (const extra of [
        { status: 'SERVICE_CREATED' },
        { source: 'ADMIN' },
        { price: '1' },
        { serviceId: 1 },
        { serviceGroupId: 1 },
        { adminId: 1 },
        { email: 'a@b.co' },
        { branchId: 1 },
        { attachment: 'data:application/pdf;base64,AAAA' },
      ]) {
        const res = await attempt(body(extra));
        expect(res.status, JSON.stringify(extra)).toBe(400);
        expect(res.body.error.details[0].code).toBe('unrecognized_keys');
      }
      expect(await prisma.serviceRequest.count()).toBe(0);
    });

    it('refuses a request without an Idempotency-Key or with a malformed one', async () => {
      const v = await visitor();
      const none = await v.agent
        .post('/api/v1/service-requests')
        .set('X-CSRF-Token', v.csrf)
        .send(body());
      expect(none.status).toBe(400);
      expect((await v.submit(body(), 'not-a-uuid')).status).toBe(400);
    });

    it('the honeypot gets a generic 400 and nothing is stored', async () => {
      const v = await visitor();
      const res = await v.submit(body({ website: 'http://spam.example' }));
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].message).toBe('request_rejected');
      expect(await prisma.serviceRequest.count()).toBe(0);
    });

    it('a retry with the same key replays the same reference; a changed body with that key is a 409', async () => {
      const v = await visitor();
      const key = randomUUID();
      const first = await v.submit(body(), key);
      const again = await v.submit(body(), key);
      expect(first.status).toBe(201);
      expect(again.status).toBe(200);
      expect(again.body.request.reference).toBe(first.body.request.reference);
      const changed = await v.submit(body({ requestedName: 'شيء آخر' }), key);
      expect(changed.status).toBe(409);
      expect(changed.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
      expect(await prisma.serviceRequest.count()).toBe(1);
    });

    it('two parallel submissions of one form store one request', async () => {
      const v = await visitor();
      const key = randomUUID();
      const results = await Promise.all([
        v.submit(body(), key),
        v.submit(body(), key),
        v.submit(body(), key),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
      expect(new Set(results.map((r) => r.body.request.reference)).size).toBe(1);
      expect(await prisma.serviceRequest.count()).toBe(1);
    });

    it('the same open request again (another key) is a 409 duplicate; a different service is fine', async () => {
      const v = await visitor();
      expect((await v.submit(body())).status).toBe(201);
      const dup = await v.submit(body({ requestedName: 'تجديد رخصة القيادة'.replace('ت', 'ت') }));
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('DUPLICATE_SERVICE_REQUEST');
      expect((await v.submit(body({ requestedName: 'خدمة مختلفة' }))).status).toBe(201);
    });

    it('caps open requests per phone (429) and per IP (429)', async () => {
      const v = await visitor();
      for (const n of [1, 2, 3]) {
        expect((await v.submit(body({ requestedName: `خدمة ${n}` }))).status).toBe(201);
      }
      const perPhone = await v.submit(body({ requestedName: 'خدمة 4' }));
      expect(perPhone.status).toBe(429);
      expect(perPhone.body.error.code).toBe('TOO_MANY_SERVICE_REQUESTS');

      // Per IP: 5 per hour, every attempt counts (this one is the 5th, the next is refused before validation).
      expect((await v.submit(body({ phone: '0551234567', requestedName: 'خدمة 5' }))).status).toBe(
        201,
      );
      const perIp = await v.submit(body({ phone: '0561234567', requestedName: 'خدمة 6' }));
      expect(perIp.status).toBe(429);
      expect(await prisma.serviceRequest.count()).toBe(4);
    });
  });

  describe('admin access', () => {
    it('anonymous is 401 and an employee is 403 on every admin route; nothing is read or changed', async () => {
      const req = await createServiceRequest(ctx);
      const anon = request(app);
      expect((await anon.get('/api/v1/admin/service-requests')).status).toBe(401);
      expect((await anon.get(`/api/v1/admin/service-requests/${req.id}`)).status).toBe(401);

      const employee = await staff('EMPLOYEE');
      expect((await employee.get('/service-requests')).status).toBe(403);
      expect((await employee.get(`/service-requests/${req.id}`)).status).toBe(403);
      for (const action of ['review', 'reject', 'notified']) {
        expect((await employee.post(`/service-requests/${req.id}/${action}`, {})).status).toBe(403);
      }
      expect(
        (await employee.post(`/service-requests/${req.id}/create-service`, serviceBody())).status,
      ).toBe(403);
      expect(await countServices()).toBe(1);
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } })).status,
      ).toBe('PENDING');
      expect(await auditRows('service_request.contact_viewed')).toEqual([]);
    });

    it('the list has no customer name or phone; the detail has them and is audited on every view', async () => {
      const req = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');
      const list = await admin.get('/service-requests?status=PENDING');
      expect(list.status).toBe(200);
      expect(list.body.counts).toEqual({
        PENDING: 1,
        IN_REVIEW: 0,
        SERVICE_CREATED: 0,
        REJECTED: 0,
      });
      expect(list.body.requests).toHaveLength(1);
      const listText = JSON.stringify(list.body);
      expect(listText).not.toContain(PHONE_STORED);
      expect(listText).not.toContain('طالب خدمة سري');
      expect(listText).not.toContain('وصف سري');

      const detail = await admin.get(`/service-requests/${req.id}`);
      expect(detail.status).toBe(200);
      expect(detail.body.request).toMatchObject({
        reference: req.publicRef,
        customerName: 'طالب خدمة سري',
        customerPhone: PHONE_STORED,
        status: 'PENDING',
        whatsappUrl: null,
      });
      await admin.get(`/service-requests/${req.id}`);
      const views = await auditRows('service_request.contact_viewed');
      expect(views.map((r) => [r.actorId, r.targetId])).toEqual([
        [admin.row.id, String(req.id)],
        [admin.row.id, String(req.id)],
      ]);
      expect((await admin.get('/service-requests/999999')).status).toBe(404);
    });

    it('filters by status and group; unknown query keys are refused', async () => {
      await createServiceRequest(ctx);
      await createServiceRequest(ctx, {
        status: 'REJECTED',
        decidedAt: new Date(),
        decidedById: (await createStaff(ctx, { role: 'ADMIN' })).id,
      });
      const admin = await staff('ADMIN');
      expect((await admin.get('/service-requests')).body.requests).toHaveLength(2);
      expect((await admin.get('/service-requests?status=REJECTED')).body.requests).toHaveLength(1);
      expect(
        (await admin.get(`/service-requests?groupId=${ctx.service.serviceGroupId}`)).body.requests,
      ).toHaveLength(2);
      expect((await admin.get('/service-requests?groupId=99999')).body.requests).toHaveLength(0);
      expect((await admin.get('/service-requests?status=NOPE')).status).toBe(400);
      expect((await admin.get('/service-requests?phone=1')).status).toBe(400);
    });
  });

  describe('review and reject', () => {
    it('PENDING -> IN_REVIEW -> REJECTED, each once, each audited; a rejected request cannot be converted', async () => {
      const req = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');

      expect((await admin.post(`/service-requests/${req.id}/review`, {})).body).toEqual({
        changed: true,
        status: 'IN_REVIEW',
      });
      expect((await admin.post(`/service-requests/${req.id}/review`, {})).body).toEqual({
        changed: false,
        status: 'IN_REVIEW',
      });
      expect(
        (await admin.post(`/service-requests/${req.id}/review`, { status: 'PENDING' })).status,
      ).toBe(400);

      const rejected = await admin.post(`/service-requests/${req.id}/reject`, {
        reason: 'خارج نطاق عملنا',
      });
      expect(rejected.body).toEqual({ changed: true, status: 'REJECTED' });
      expect((await admin.post(`/service-requests/${req.id}/reject`, {})).body.changed).toBe(false);
      expect((await admin.post(`/service-requests/${req.id}/review`, {})).body.error.code).toBe(
        'SERVICE_REQUEST_CLOSED',
      );

      const convert = await admin.post(`/service-requests/${req.id}/create-service`, serviceBody());
      expect(convert.status).toBe(409);
      expect(convert.body.error.code).toBe('SERVICE_REQUEST_CLOSED');
      expect(await countServices()).toBe(1);

      const row = await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } });
      expect(row).toMatchObject({
        status: 'REJECTED',
        rejectReason: 'خارج نطاق عملنا',
        decidedById: admin.row.id,
        reviewedById: admin.row.id,
      });
      expect(await auditRows('service_request.review_started')).toHaveLength(1);
      expect(await auditRows('service_request.rejected')).toHaveLength(1);
    });

    it('reject works without a body; an over-long reason is a 400', async () => {
      const a = await createServiceRequest(ctx);
      const b = await createServiceRequest(ctx, { requestedName: 'أخرى' });
      const admin = await staff('ADMIN');
      expect((await admin.post(`/service-requests/${a.id}/reject`)).status).toBe(200);
      expect(
        (await admin.post(`/service-requests/${b.id}/reject`, { reason: 'x'.repeat(501) })).status,
      ).toBe(400);
    });
  });

  describe('create a service from a request', () => {
    it('creates an ACTIVE public service, links the request, audits both, bumps the catalog cache', async () => {
      const req = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');
      const before = catalogVersion();

      const res = await admin.post(`/service-requests/${req.id}/create-service`, serviceBody());
      expect(res.status).toBe(201);
      expect(res.body.request).toEqual({ id: req.id, status: 'SERVICE_CREATED' });

      const service = await prisma.service.findUniqueOrThrow({
        where: { slug: 'driving-licence-renewal' },
      });
      expect(service).toMatchObject({ active: true, priceHalalas: 7500, requiredDocsAr: [] });
      const row = await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } });
      expect(row).toMatchObject({
        status: 'SERVICE_CREATED',
        createdServiceId: service.id,
        decidedById: admin.row.id,
      });
      expect(row.decidedAt).toBeInstanceOf(Date);
      expect(catalogVersion()).toBe(before + 1);

      expect((await auditRows('service.create')).map((r) => r.targetId)).toContain(
        String(service.id),
      );
      expect((await auditRows('service_request.service_created')).map((r) => r.targetId)).toEqual([
        String(req.id),
      ]);

      // Visible in the public catalog in its group, and bookable through the normal flow.
      const pub = await request(app).get('/api/v1/services/driving-licence-renewal');
      expect(pub.status).toBe(200);
      expect(pub.body.service.priceHalalas).toBe(7500);
      expect(
        (await request(app).get('/api/v1/services/driving-licence-renewal/booking-options')).status,
      ).toBe(200);
    });

    it('a converted request cannot be converted again', async () => {
      const req = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');
      expect(
        (await admin.post(`/service-requests/${req.id}/create-service`, serviceBody())).status,
      ).toBe(201);
      const again = await admin.post(
        `/service-requests/${req.id}/create-service`,
        serviceBody({ slug: 'second-one' }),
      );
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('SERVICE_REQUEST_CLOSED');
      expect(await prisma.service.findUnique({ where: { slug: 'second-one' } })).toBeNull();
      expect((await admin.post(`/service-requests/${req.id}/reject`, {})).body.error.code).toBe(
        'SERVICE_REQUEST_CLOSED',
      );
    });

    it('concurrent conversions by several admins create exactly ONE service', async () => {
      for (let round = 0; round < 5; round += 1) {
        const req = await createServiceRequest(ctx, { requestedName: `خدمة ${round}` });
        const admins = await Promise.all([staff('ADMIN'), staff('ADMIN'), staff('ADMIN')]);
        const results = await Promise.all(
          admins.map((a, i) =>
            a.post(
              `/service-requests/${req.id}/create-service`,
              serviceBody({ slug: `race-${round}-${i}` }),
            ),
          ),
        );
        expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
        const created = await prisma.service.findMany({
          where: { slug: { startsWith: `race-${round}-` } },
        });
        expect(created).toHaveLength(1);
        const row = await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } });
        expect(row.createdServiceId).toBe(created[0].id);
        expect(
          (await auditRows('service_request.service_created')).filter(
            (r) => r.targetId === String(req.id),
          ),
        ).toHaveLength(1);
      }
    });

    it('a taken slug rolls everything back: no new service, the request stays open, no audit row, no cache bump', async () => {
      const req = await createServiceRequest(ctx, {
        status: 'IN_REVIEW',
        reviewedAt: new Date(),
        reviewedById: (await createStaff(ctx, { role: 'ADMIN' })).id,
      });
      const admin = await staff('ADMIN');
      const before = catalogVersion();
      const services = await countServices();
      const res = await admin.post(
        `/service-requests/${req.id}/create-service`,
        serviceBody({ slug: 'copy' }),
      );
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SLUG_TAKEN');
      expect(await countServices()).toBe(services);
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } })).status,
      ).toBe('IN_REVIEW');
      expect(await auditRows('service_request.service_created')).toEqual([]);
      expect(catalogVersion()).toBe(before);
    });

    it('reuses the catalog rules: invalid price, invalid form, missing slug and inactive group are refused with nothing saved', async () => {
      const req = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');
      const services = await countServices();
      const bad = [
        serviceBody({ price: '0' }),
        serviceBody({ price: 'abc' }),
        serviceBody({ slug: 'Bad Slug' }),
        serviceBody({ pricingModel: 'PER_UNIT', priceUnitLabel: 'للعقد' }), // no quantity field
        serviceBody({
          formSchema: {
            fields: [
              { name: 'pw', label: 'كلمة المرور', type: 'text', required: true, maxLength: 20 },
            ],
          },
        }),
        serviceBody({ requiredDocsAr: ['الهوية'] }),
        serviceBody({ active: false }),
      ];
      const { slug: _s, ...noSlug } = serviceBody();
      bad.push(noSlug);
      for (const payload of bad) {
        const res = await admin.post(`/service-requests/${req.id}/create-service`, payload);
        expect(res.status, JSON.stringify(payload).slice(0, 80)).toBe(400);
      }
      await prisma.serviceGroup.update({
        where: { id: ctx.service.serviceGroupId },
        data: { active: false },
      });
      const hidden = await admin.post(`/service-requests/${req.id}/create-service`, serviceBody());
      expect(hidden.status).toBe(400);
      expect(hidden.body.error.details[0].message).toBe('invalid_group');
      expect(await countServices()).toBe(services);
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } })).status,
      ).toBe('PENDING');
    });

    it('the database refuses a second request linked to the same service and a status without its columns', async () => {
      const req = await createServiceRequest(ctx);
      const other = await createServiceRequest(ctx, { requestedName: 'ثانية' });
      const admin = await staff('ADMIN');
      await admin.post(`/service-requests/${req.id}/create-service`, serviceBody());
      const service = await prisma.service.findUniqueOrThrow({
        where: { slug: 'driving-licence-renewal' },
      });
      await expect(
        prisma.serviceRequest.update({
          where: { id: other.id },
          data: {
            status: 'SERVICE_CREATED',
            createdServiceId: service.id,
            decidedAt: new Date(),
            decidedById: admin.row.id,
          },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.serviceRequest.update({
          where: { id: other.id },
          data: { status: 'SERVICE_CREATED' },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.serviceRequest.update({
          where: { id: other.id },
          data: { notifiedAt: new Date(), notifiedById: admin.row.id },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.serviceRequest.update({
          where: { id: other.id },
          data: { customerPhone: '0501234567' },
        }),
      ).rejects.toThrow();
    });
  });

  describe('WhatsApp notification', () => {
    async function converted() {
      const req = await createServiceRequest(ctx, { customerName: 'سارة‮' });
      const admin = await staff('ADMIN');
      await admin.post(`/service-requests/${req.id}/create-service`, serviceBody());
      return { req, admin };
    }

    it('prepares a safe wa.me link with the name, service, price and public link; never sends anything', async () => {
      const { req, admin } = await converted();
      const { request: detail } = (await admin.get(`/service-requests/${req.id}`)).body;
      const url = new URL(detail.whatsappUrl);
      expect(url.origin).toBe('https://wa.me');
      expect(url.pathname).toBe(`/${PHONE_STORED}`);
      expect([...url.searchParams.keys()]).toEqual(['text']);
      const text = url.searchParams.get('text');
      expect(text).toContain('مرحباً سارة،'); // the bidi override was removed
      expect(text).not.toContain('‮');
      expect(text).toContain('تجديد رخصة القيادة');
      expect(text).toContain('75.00 ريال');
      expect(text).toContain('/s/driving-licence-renewal');
      expect(text).not.toContain('وصف سري');
      expect(detail.createdService).toMatchObject({
        publiclyVisible: true,
        slug: 'driving-licence-renewal',
      });
      // Opening the link (reading the detail) records nothing.
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: req.id } })).notifiedAt,
      ).toBeNull();
    });

    it('no link while the request is not converted, or when the service is hidden', async () => {
      const pending = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');
      expect(
        (await admin.get(`/service-requests/${pending.id}`)).body.request.whatsappUrl,
      ).toBeNull();
      const { req } = await converted();
      await prisma.service.update({
        where: { slug: 'driving-licence-renewal' },
        data: { active: false },
      });
      expect((await admin.get(`/service-requests/${req.id}`)).body.request.whatsappUrl).toBeNull();
    });

    it('the confirmation is idempotent: one audit row, the first admin and time win, parallel clicks included', async () => {
      const { req, admin } = await converted();
      const second = await staff('ADMIN');
      const results = await Promise.all([
        admin.post(`/service-requests/${req.id}/notified`, {}),
        second.post(`/service-requests/${req.id}/notified`, {}),
        admin.post(`/service-requests/${req.id}/notified`),
      ]);
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(results.filter((r) => r.body.alreadyNotified === false)).toHaveLength(1);
      expect(new Set(results.map((r) => r.body.notifiedAt)).size).toBe(1);
      expect(await auditRows('service_request.customer_notified')).toHaveLength(1);
      expect(
        (await admin.post(`/service-requests/${req.id}/notified`, { notifiedAt: '2020-01-01' }))
          .status,
      ).toBe(400);
    });

    it('cannot confirm a notification before the service exists', async () => {
      const req = await createServiceRequest(ctx);
      const admin = await staff('ADMIN');
      const res = await admin.post(`/service-requests/${req.id}/notified`, {});
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SERVICE_NOT_CREATED');
      expect(await auditRows('service_request.customer_notified')).toEqual([]);
    });
  });

  describe('privacy and retention', () => {
    it('retention blanks name, phone and description after 24 months, keeps the request and its service', async () => {
      const old = await createServiceRequest(ctx, { daysAgo: 25 * 31 });
      const recent = await createServiceRequest(ctx, { daysAgo: 10, requestedName: 'حديثة' });
      expect(await anonymizeOld({ months: 24, limit: 10 })).toBe(1);
      expect(await anonymizeOld({ months: 24, limit: 10 })).toBe(0);
      const row = await prisma.serviceRequest.findUniqueOrThrow({ where: { id: old.id } });
      expect(row).toMatchObject({
        customerName: '',
        customerPhone: '',
        description: '',
        requestedName: 'خدمة جديدة',
        status: 'PENDING',
      });
      expect(row.anonymizedAt).toBeInstanceOf(Date);
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: recent.id } })).customerPhone,
      ).toBe(PHONE_STORED);

      // An anonymized request shows nothing personal, writes no view audit, and cannot be "notified".
      const admin = await staff('ADMIN');
      const detail = (await admin.get(`/service-requests/${old.id}`)).body.request;
      expect(detail).toMatchObject({ anonymized: true, customerPhone: '', whatsappUrl: null });
      expect(await auditRows('service_request.contact_viewed')).toEqual([]);
    });

    it('export and erase by ticket code + phone cover the service requests with that phone', async () => {
      const admin = await createStaff(ctx, { role: 'ADMIN' });
      const ticket = await createTicket(ctx, { status: 'COMPLETED' });
      const mine = await createServiceRequest(ctx);
      const other = await createServiceRequest(ctx, {
        customerPhone: '966551234567',
        requestedName: 'لغيره',
      });

      const data = await exportCustomerData({
        code: ticket.publicCode,
        phone: '0501234567',
        staffEmail: admin.email,
      });
      expect(data.serviceRequests.map((r) => r.reference)).toEqual([mine.publicRef]);
      expect(data.serviceRequests[0]).toMatchObject({
        phone: PHONE_STORED,
        description: 'وصف سري للخدمة المطلوبة من العميل.',
      });

      const dry = await eraseCustomerData({
        code: ticket.publicCode,
        phone: '0501234567',
        staffEmail: admin.email,
      });
      expect(dry).toMatchObject({ erased: false, serviceRequests: [mine.publicRef] });
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: mine.id } })).anonymizedAt,
      ).toBeNull();

      await eraseCustomerData({
        code: ticket.publicCode,
        phone: '0501234567',
        staffEmail: admin.email,
        confirm: true,
      });
      expect(
        await prisma.serviceRequest.findUniqueOrThrow({ where: { id: mine.id } }),
      ).toMatchObject({ customerPhone: '', description: '' });
      expect(
        (await prisma.serviceRequest.findUniqueOrThrow({ where: { id: other.id } })).customerPhone,
      ).toBe('966551234567');
    });

    it('a customer without a booking is verified by request reference + phone (service requests only)', async () => {
      const admin = await createStaff(ctx, { role: 'ADMIN' });
      await createTicket(ctx, { status: 'COMPLETED' }); // same phone, but a ticket needs phone AND email
      const req = await createServiceRequest(ctx);
      const data = await exportCustomerData({
        code: req.publicRef.toLowerCase(),
        phone: '0501234567',
        staffEmail: admin.email,
      });
      expect(data.tickets).toEqual([]);
      expect(data.serviceRequests.map((r) => r.reference)).toEqual([req.publicRef]);
      await expect(
        exportCustomerData({ code: req.publicRef, phone: '0559999999', staffEmail: admin.email }),
      ).rejects.toMatchObject({ code: 'NO_MATCH' });
      const result = await eraseCustomerData({
        code: req.publicRef,
        phone: '0501234567',
        staffEmail: admin.email,
        confirm: true,
      });
      expect(result).toMatchObject({ erased: true, tickets: [], serviceRequests: [req.publicRef] });
      expect((await auditRows('customer.data_erased')).map((r) => r.targetId)).toEqual([
        req.publicRef,
      ]);
    });
  });
});
