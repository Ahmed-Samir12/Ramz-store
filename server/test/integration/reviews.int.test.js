import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import { eraseCustomerData } from '../../src/modules/privacy/customer-data.service.js';
import {
  auditRows,
  createCatalog,
  createStaff,
  createTicket,
  PASSWORD,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

const { createApp } = await import('../../src/app.js');

// T8.8 (ADR-058): customer reviews through the real app, CSRF, validation and Postgres. Nothing is mocked.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
let app; // fresh per test: the in-memory rate limiters and the per-code throttle start empty
let ctx;

const PHONE = '0501234567'; // fixtures store 966501234567

async function visitor() {
  const agent = request.agent(app);
  const { body } = await agent.get('/api/v1/csrf');
  return {
    post: (path, payload) =>
      agent.post(`/api/v1${path}`).set('X-CSRF-Token', body.csrfToken).send(payload),
    get: (path) => agent.get(`/api/v1${path}`),
  };
}

async function admin() {
  const staff = await createStaff(ctx, { role: 'ADMIN' });
  const session = await loginAs(app, staff.email, PASSWORD);
  expect(session.res.status).toBe(200);
  return {
    staff,
    get: (p) => session.agent.get(`/api/v1${p}`),
    post: (p) => session.agent.post(`/api/v1${p}`).set('X-CSRF-Token', session.csrfToken).send({}),
  };
}

const review = (ticket, over = {}) => ({
  publicCode: ticket.publicCode,
  phone: PHONE,
  displayName: 'نورة ع.',
  rating: 5,
  text: 'خدمة ممتازة وسريعة، شكراً لكم.',
  consent: true,
  ...over,
});

integrationDescribe('customer reviews', () => {
  beforeEach(async () => {
    await resetDb();
    app = createApp();
    ctx = await createCatalog();
  });

  it('a completed ticket can be reviewed once; the review waits for approval and is not public yet', async () => {
    const ticket = await createTicket(ctx, { status: 'COMPLETED' });
    const v = await visitor();

    const res = await v.post('/reviews', review(ticket));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ review: { status: 'PENDING' } });

    const row = await prisma.review.findFirstOrThrow({ where: { ticketId: ticket.id } });
    expect(row).toMatchObject({ displayName: 'نورة ع.', rating: 5, status: 'PENDING' });
    expect(row.consentAt).toBeInstanceOf(Date);

    expect((await v.get('/reviews')).body.reviews).toEqual([]);

    const again = await v.post('/reviews', review(ticket, { text: 'مرة ثانية لنفس الطلب.' }));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('REVIEW_EXISTS');
  });

  it('only a completed ticket, only with the right phone, and the same 404 for a wrong phone or code', async () => {
    const open = await createTicket(ctx, { status: 'PAID_UNASSIGNED' });
    const done = await createTicket(ctx, { status: 'COMPLETED' });
    const v = await visitor();

    const notDone = await v.post('/reviews', review(open));
    expect(notDone.status).toBe(409);
    expect(notDone.body.error.code).toBe('REVIEW_NOT_ALLOWED');

    const wrongPhone = await v.post('/reviews', review(done, { phone: '0507654321' }));
    const unknown = await v.post('/reviews', review(done, { publicCode: 'RZ-ZZZZ2222' }));
    expect(wrongPhone.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(wrongPhone.body.error.code).toBe(unknown.body.error.code);
    expect(await prisma.review.count()).toBe(0);
  });

  it('refuses no consent, a bad rating, links, a filled honeypot and extra fields', async () => {
    const ticket = await createTicket(ctx, { status: 'COMPLETED' });
    const v = await visitor();
    const bad = [
      review(ticket, { consent: false }),
      review(ticket, { rating: 6 }),
      review(ticket, { rating: 0 }),
      review(ticket, { text: 'زوروا موقعنا https://spam.example الآن' }),
      review(ticket, { text: 'قصير' }),
      review(ticket, { displayName: 'ن' }),
      review(ticket, { website: 'http://bot' }),
      review(ticket, { status: 'APPROVED' }),
    ];
    for (const body of bad) {
      const res = await v.post('/reviews', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(await prisma.review.count()).toBe(0);
  });

  it('needs the CSRF token like every other public write', async () => {
    const ticket = await createTicket(ctx, { status: 'COMPLETED' });
    const res = await request(app).post('/api/v1/reviews').send(review(ticket));
    expect(res.status).toBe(403);
  });

  it('an admin approves (public, with audit row) or hides it; employees cannot', async () => {
    const t1 = await createTicket(ctx, { status: 'COMPLETED' });
    const t2 = await createTicket(ctx, { status: 'COMPLETED' });
    const v = await visitor();
    await v.post('/reviews', review(t1));
    await v.post(
      '/reviews',
      review(t2, { displayName: 'فهد', rating: 2, text: 'تأخر الطلب قليلاً.' }),
    );
    const [r1, r2] = await prisma.review.findMany({ orderBy: { id: 'asc' } });

    const employee = await createStaff(ctx);
    const emp = await loginAs(app, employee.email, PASSWORD);
    const denied = await emp.agent
      .post(`/api/v1/admin/reviews/${r1.id}/approve`)
      .set('X-CSRF-Token', emp.csrfToken);
    expect(denied.status).toBe(403);

    const a = await admin();
    const queue = await a.get('/admin/reviews');
    expect(queue.status).toBe(200);
    expect(queue.body.reviews.map((r) => r.id)).toEqual([r1.id, r2.id]); // oldest first
    expect(queue.body.reviews[0]).toMatchObject({ ticketCode: t1.publicCode, status: 'PENDING' });

    expect((await a.post(`/admin/reviews/${r1.id}/approve`)).body).toEqual({ changed: true });
    expect((await a.post(`/admin/reviews/${r1.id}/approve`)).body).toEqual({ changed: false });
    expect((await a.post(`/admin/reviews/${r2.id}/hide`)).body).toEqual({ changed: true });
    expect((await a.post('/admin/reviews/999999/hide')).status).toBe(404);

    const pub = await v.get('/reviews');
    expect(pub.body.reviews).toEqual([
      {
        id: r1.id,
        name: 'نورة ع.',
        rating: 5,
        text: 'خدمة ممتازة وسريعة، شكراً لكم.',
        service: 'تصوير',
        createdAt: expect.any(String),
      },
    ]);
    // Nothing that identifies the customer or the ticket is public.
    expect(JSON.stringify(pub.body)).not.toMatch(/966|secret|RZ-/);

    expect((await auditRows('review.approved')).map((r) => r.targetId)).toEqual([String(r1.id)]);
    expect((await auditRows('review.hidden')).map((r) => r.targetId)).toEqual([String(r2.id)]);
    const hidden = await prisma.review.findUniqueOrThrow({ where: { id: r2.id } });
    expect(hidden).toMatchObject({ status: 'HIDDEN', decidedById: a.staff.id });
  });

  it('a customer data erase deletes the review, published or not', async () => {
    const ticket = await createTicket(ctx, { status: 'COMPLETED' });
    const v = await visitor();
    await v.post('/reviews', review(ticket));
    const a = await admin();
    const { id } = await prisma.review.findFirstOrThrow();
    await a.post(`/admin/reviews/${id}/approve`);

    await eraseCustomerData({
      code: ticket.publicCode,
      phone: PHONE,
      staffEmail: a.staff.email,
      confirm: true,
    });

    expect(await prisma.review.count()).toBe(0);
    expect((await v.get('/reviews')).body.reviews).toEqual([]);
  });
});
