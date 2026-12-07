import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { globalLimitKey } from '../../src/shared/middleware/rate-limit.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import { createCatalog, createStaff, PASSWORD } from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';
import { loginAs } from '../helpers/staff-login.js';

// Review S1 (ADR-042): staff in one shop share the office IP. The global limit counts a logged-in staff member on
// their own, so customers (or a bot) on the same IP cannot lock the staff out, and staff do not use up the IP.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

async function burst(app, count, path = '/api/v1/catalog') {
  const statuses = [];
  for (let sent = 0; sent < count; sent += 50) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(50, count - sent) }, () => request(app).get(path)),
    );
    statuses.push(...batch.map((res) => res.status));
  }
  return statuses;
}

describe('globalLimitKey', () => {
  it('uses the staff id from the session, else the IP', () => {
    expect(globalLimitKey({ session: { staffId: 7 }, ip: '10.0.0.1' })).toBe('staff:7');
    expect(globalLimitKey({ session: {}, ip: '10.0.0.1' })).toBe('ip:10.0.0.1');
    expect(globalLimitKey({ ip: '10.0.0.1' })).toBe('ip:10.0.0.1');
    expect(globalLimitKey({ session: { staffId: '7' }, ip: '10.0.0.1' })).toBe('ip:10.0.0.1');
    // IPv6: one /56 network is one key, so a client cannot rotate addresses inside its range.
    expect(globalLimitKey({ ip: '2001:db8:0:1::1' })).toBe(
      globalLimitKey({ ip: '2001:db8:0:1::2' }),
    );
  });
});

integrationDescribe('global rate limit per staff member (S1)', () => {
  let ctx;
  beforeEach(async () => {
    await idle();
    await resetDb();
    ctx = await createCatalog();
  });

  it('an IP used up by anonymous traffic does not lock out a logged-in employee on it', async () => {
    const app = createApp();
    const staff = await createStaff(ctx);
    const session = await loginAs(app, staff.email, PASSWORD);
    expect(session.res.status).toBe(200);

    const anonymous = await burst(app, 620);
    expect(anonymous.filter((s) => s === 429).length).toBeGreaterThan(0);
    expect((await request(app).get('/api/v1/catalog')).status).toBe(429);

    expect((await session.agent.get('/api/v1/staff/me')).status).toBe(200);
  }, 60_000);

  it('each employee has their own budget, and still has one', async () => {
    const app = createApp();
    const a = await loginAs(app, (await createStaff(ctx)).email, PASSWORD);
    const b = await loginAs(app, (await createStaff(ctx)).email, PASSWORD);

    let blocked = 0;
    for (let sent = 0; sent < 620; sent += 50) {
      const batch = await Promise.all(
        Array.from({ length: Math.min(50, 620 - sent) }, () => a.agent.get('/api/v1/staff/me')),
      );
      blocked += batch.filter((res) => res.status === 429).length;
    }
    expect(blocked).toBeGreaterThan(0); // a has a limit
    expect((await b.agent.get('/api/v1/staff/me')).status).toBe(200); // b is not affected
    expect((await request(app).get('/api/v1/catalog')).status).toBe(200); // nor the IP
  }, 60_000);
});
