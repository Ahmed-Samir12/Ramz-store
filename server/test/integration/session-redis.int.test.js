import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { redis } from '../../src/database/redis.js';

// Checks the production setup: sessions and rate limit counters stored in a real Redis.
describe.skipIf(!process.env.TEST_REDIS_URL)('sessions, CSRF and rate limits on real Redis', () => {
  let app;

  beforeAll(async () => {
    await redis.connect();
    app = createApp({ useRedis: true }); // created after connecting, so the rate limit store can set itself up
  });
  afterAll(async () => {
    const keys = [...(await redis.keys('rz:sess:*')), ...(await redis.keys('rz:rl:global:*'))];
    if (keys.length > 0) await redis.del(keys);
    await redis.close();
  });

  it('stores the session in Redis and checks the CSRF token', async () => {
    const browser = request.agent(app);
    const { body } = await browser.get('/api/v1/csrf');
    expect((await redis.keys('rz:sess:*')).length).toBeGreaterThan(0);

    await browser.post('/api/v1/anything').send({}).expect(403); // no token
    await browser.post('/api/v1/anything').set('X-CSRF-Token', body.csrfToken).send({}).expect(404); // check passed
  });

  it('counts requests in Redis', async () => {
    await request(app).get('/api/v1/csrf');
    expect((await redis.keys('rz:rl:global:*')).length).toBeGreaterThan(0);
  });
});
