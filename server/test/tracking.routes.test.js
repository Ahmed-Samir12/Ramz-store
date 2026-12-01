import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The tracking route with its two limits. Only the database layer is replaced; the limits use the memory store.
const mocks = vi.hoisted(() => ({ repo: { findTicketByCodeAndPhone: vi.fn() } }));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/tracking/tracking.repository.js', () => mocks.repo);

const { errorHandler } = await import('../src/shared/middleware/error-handler.js');
const { trackingRouter } = await import('../src/modules/tracking/tracking.routes.js');

const CODE = 'RZ-ABCD2345';
const PHONE = '0501234567';
const row = {
  publicCode: CODE,
  status: 'PAID_UNASSIGNED',
  serviceNameSnapshot: 'تصوير',
  branch: { nameAr: 'فرع الرياض' },
  createdAt: new Date('2026-11-29T10:00:00Z'),
  paidAt: new Date('2026-11-29T10:05:00Z'),
  dueAt: new Date('2026-11-30T10:05:00Z'),
  completedAt: null,
  timedOutAt: null,
};

// A fresh app per test: the counters live in the app's memory store. Only the POST route is needed.
function appWith(policy) {
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1',
    trackingRouter(false, {
      maxFailedPerIp: 1000,
      maxFailedPerCode: 3,
      windowMs: 60_000,
      ...policy,
    }),
  );
  app.use(errorHandler);
  return app;
}

const track = (app, body = { publicCode: CODE, phone: PHONE }) =>
  request(app).post('/api/v1/track').send(body);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.repo.findTicketByCodeAndPhone.mockImplementation(async (code, phone) =>
    code === CODE && phone === '966501234567' ? row : null,
  );
});

describe('POST /track', () => {
  it('answers with the ticket and asks the database with the normalized code and phone', async () => {
    const res = await track(appWith());

    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({
      publicCode: CODE,
      status: 'PAID_UNASSIGNED',
      branchName: 'فرع الرياض',
    });
    expect(mocks.repo.findTicketByCodeAndPhone).toHaveBeenCalledWith(CODE, '966501234567');
  });

  it('a wrong phone and an unknown code give exactly the same answer', async () => {
    const app = appWith();

    const wrongPhone = await track(app, { publicCode: CODE, phone: '0507654321' });
    const unknownCode = await track(app, { publicCode: 'RZ-ZZZZ2222', phone: PHONE });

    expect(wrongPhone.status).toBe(404);
    expect(unknownCode.status).toBe(404);
    expect(wrongPhone.body.error.code).toBe('TICKET_NOT_FOUND');
    // Same body except the request id, which is per request.
    const strip = ({ error }) => ({ code: error.code, message: error.message });
    expect(strip(unknownCode.body)).toEqual(strip(wrongPhone.body));
  });

  it('badly formed input is a 400 that never echoes the values', async () => {
    const res = await track(appWith(), { publicCode: 'secret-code-value', phone: '0000secret' });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(mocks.repo.findTicketByCodeAndPhone).not.toHaveBeenCalled();
  });
});

describe('per-code limit', () => {
  it('blocks the next attempt after the allowed wrong guesses, even with the right phone', async () => {
    const app = appWith();

    for (let i = 0; i < 3; i += 1) {
      expect((await track(app, { publicCode: CODE, phone: '0507654321' })).status).toBe(404);
    }
    const blocked = await track(app); // the correct phone

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('a blocked request does not touch the database and does not push the counter further', async () => {
    const app = appWith();
    for (let i = 0; i < 3; i += 1) await track(app, { publicCode: CODE, phone: '0507654321' });
    mocks.repo.findTicketByCodeAndPhone.mockClear();

    await track(app);
    await track(app);

    expect(mocks.repo.findTicketByCodeAndPhone).not.toHaveBeenCalled();
  });

  it('an unknown code is limited exactly like a real one', async () => {
    const app = appWith();

    for (let i = 0; i < 3; i += 1) await track(app, { publicCode: 'RZ-ZZZZ2222', phone: PHONE });

    expect((await track(app, { publicCode: 'RZ-ZZZZ2222', phone: PHONE })).status).toBe(429);
  });

  it('other codes are not affected', async () => {
    const app = appWith();
    for (let i = 0; i < 3; i += 1) await track(app, { publicCode: 'RZ-ZZZZ2222', phone: PHONE });

    expect((await track(app)).status).toBe(200);
  });

  it('a correct answer resets the counter, so success never uses up the allowance', async () => {
    const app = appWith();

    for (let round = 0; round < 3; round += 1) {
      await track(app, { publicCode: CODE, phone: '0507654321' });
      await track(app, { publicCode: CODE, phone: '0507654321' });
      expect((await track(app)).status).toBe(200); // 2 failures, then success: counter back to zero
    }
  });

  it('50 parallel wrong guesses let exactly the allowed number through to the database', async () => {
    const app = appWith();

    const answers = await Promise.all(
      Array.from({ length: 50 }, () => track(app, { publicCode: CODE, phone: '0507654321' })),
    );

    expect(answers.filter((r) => r.status === 404)).toHaveLength(3);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(47);
    expect(mocks.repo.findTicketByCodeAndPhone).toHaveBeenCalledTimes(3);
  });
});

describe('per-IP limit', () => {
  it('counts failures (including malformed requests) but not successes', async () => {
    const app = appWith({ maxFailedPerIp: 3, maxFailedPerCode: 1000 });

    for (let i = 0; i < 10; i += 1) expect((await track(app)).status).toBe(200); // successes are free

    expect((await track(app, { publicCode: CODE, phone: '0507654321' })).status).toBe(404);
    expect((await track(app, { publicCode: 'bad', phone: PHONE })).status).toBe(400);
    expect((await track(app, { publicCode: CODE, phone: '0507654321' })).status).toBe(404);

    expect((await track(app)).status).toBe(429); // the 4th failure-or-request is refused, even a good one
  });
});
