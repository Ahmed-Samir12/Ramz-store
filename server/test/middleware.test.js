import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildConfig, parseEnv } from '../src/config.js';
import { errorHandler } from '../src/shared/middleware/error-handler.js';
import { createLimiter } from '../src/shared/middleware/rate-limit.js';
import { securityHeaders } from '../src/shared/middleware/security-headers.js';
import { validate } from '../src/shared/middleware/validate.js';

describe('validate', () => {
  const schema = z.object({ name: z.string().trim().min(2).max(50) }).strict();

  function run(body) {
    const req = { body };
    const next = vi.fn();
    validate({ body: schema })(req, {}, next);
    return { req, next };
  }

  it('puts the cleaned values in req.validated', () => {
    const { req, next } = run({ name: '  Ahmed  ' });
    expect(next).toHaveBeenCalledWith();
    expect(req.validated.body).toEqual({ name: 'Ahmed' });
  });

  it('reports field names and rule codes but never the sent values', () => {
    const { next } = run({ name: 'x', extra: 'secret-value-123' });
    const error = next.mock.calls[0][0];
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details.length).toBeGreaterThan(0);
    expect(JSON.stringify(error.details)).not.toContain('secret-value-123');
  });
});

describe('createLimiter', () => {
  it('answers 429 in the normal error format after the limit', async () => {
    const app = express();
    app.use(createLimiter({ name: 'test', windowMs: 60_000, limit: 2 }, false));
    app.get('/', (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    await request(app).get('/').expect(200);
    await request(app).get('/').expect(200);
    const res = await request(app).get('/');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(res.headers['ratelimit']).toBeDefined();
  });
});

describe('securityHeaders in production', () => {
  it('adds HSTS and upgrade-insecure-requests', async () => {
    const config = buildConfig(
      parseEnv({
        NODE_ENV: 'production',
        BASE_URL: 'https://example.sa',
        TRUST_PROXY: '1',
        DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db',
        REDIS_URL: 'redis://:pw@127.0.0.1:6379',
        SESSION_SECRET: 'a'.repeat(40),
        CSRF_SECRET: 'b'.repeat(40),
      }),
    );
    const app = express();
    app.use(securityHeaders(config));
    app.get('/', (req, res) => res.send('ok'));

    const res = await request(app).get('/');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(res.headers['content-security-policy']).toContain('upgrade-insecure-requests');
  });
});
