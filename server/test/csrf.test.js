import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

// There are no POST routes yet. A POST to an unknown /api URL still goes through the CSRF check first:
//   no valid token -> 403 CSRF_INVALID
//   valid token    -> 404 NOT_FOUND (the check passed, the route just does not exist)
const app = createApp();

describe('GET /api/v1/csrf and CSRF protection', () => {
  it('gives a token and sets the session and CSRF cookies', async () => {
    const res = await request(app).get('/api/v1/csrf');
    expect(res.status).toBe(200);
    expect(res.body.csrfToken.length).toBeGreaterThan(20);
    expect(res.headers['cache-control']).toBe('no-store');
    const cookies = [res.headers['set-cookie']].flat().join(';');
    expect(cookies).toContain('rz.sid=');
    expect(cookies).toContain('rz.csrf=');
    expect(cookies).toMatch(/HttpOnly/i);
    expect(cookies).toMatch(/SameSite=/i);
  });

  it('rejects a POST without a token', async () => {
    const res = await request(app).post('/api/v1/anything').send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('accepts a POST with the token from the same session', async () => {
    const browser = request.agent(app); // an agent keeps cookies, like a browser
    const { body } = await browser.get('/api/v1/csrf');
    const res = await browser.post('/api/v1/anything').set('X-CSRF-Token', body.csrfToken).send({});
    expect(res.status).toBe(404);
  });

  it('rejects a forged token', async () => {
    const browser = request.agent(app);
    await browser.get('/api/v1/csrf');
    const res = await browser.post('/api/v1/anything').set('X-CSRF-Token', 'forged').send({});
    expect(res.status).toBe(403);
  });

  it("rejects a token that belongs to another person's session", async () => {
    const victim = request.agent(app);
    const attacker = request.agent(app);
    const { body } = await victim.get('/api/v1/csrf');
    await attacker.get('/api/v1/csrf');
    const res = await attacker
      .post('/api/v1/anything')
      .set('X-CSRF-Token', body.csrfToken)
      .send({});
    expect(res.status).toBe(403);
  });

  it('does not create a session for pages that never ask for a token', async () => {
    const res = await request(app).get('/definitely-missing');
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});
