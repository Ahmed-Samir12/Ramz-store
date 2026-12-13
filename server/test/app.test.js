import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('the API', () => {
  const app = createApp();

  it('answers unknown URLs with a JSON 404 and a request id', async () => {
    const res = await request(app).get('/nope').set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toContain('تعذّر');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('gives every request a new id and ignores ids sent by the browser', async () => {
    const a = await request(app).get('/nope').set('X-Request-Id', 'forged');
    const b = await request(app).get('/nope');
    expect(a.headers['x-request-id']).not.toBe('forged');
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('does not reveal that it is Express', async () => {
    const res = await request(app).get('/nope');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('sends a strict content security policy', async () => {
    const csp = (await request(app).get('/nope')).headers['content-security-policy'];
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
  });

  it('sets the other security headers and turns caching off', async () => {
    const res = await request(app).get('/nope');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['permissions-policy']).toContain('camera=()');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('rejects broken or oversized JSON with a clear JSON error', async () => {
    const broken = await request(app)
      .post('/api/v1/x')
      .set('Content-Type', 'application/json')
      .send('{"a": ');
    expect(broken.status).toBe(400);
    expect(broken.body.error.code).toBe('BAD_REQUEST');

    const huge = await request(app)
      .post('/api/v1/x')
      .send({ text: 'a'.repeat(30_000) });
    expect(huge.status).toBe(413);
    expect(huge.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('serving the built React app', () => {
  let dist;

  beforeAll(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ramz-dist-'));
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><div id="root"></div>');
    fs.writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
  });
  afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

  it('sends index.html for the home page and for React routes', async () => {
    const app = createApp({ clientDistDir: dist });
    for (const url of ['/', '/services/printing', '/track']) {
      const res = await request(app).get(url).set('Accept', 'text/html');
      expect(res.status, url).toBe(200);
      expect(res.text).toContain('id="root"');
      expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    }
  });

  it('serves asset files', async () => {
    const res = await request(createApp({ clientDistDir: dist })).get('/assets/app-abc123.js');
    expect(res.status).toBe(200);
  });

  it('answers a missing file with a 404, never with the HTML page', async () => {
    const res = await request(createApp({ clientDistDir: dist })).get('/assets/missing.js');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('never answers an unknown /api URL with the HTML page', async () => {
    const res = await request(createApp({ clientDistDir: dist }))
      .get('/api/v1/nothing')
      .set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('still answers health checks, and still checks CSRF on POST', async () => {
    const app = createApp({ clientDistDir: dist });
    expect((await request(app).get('/livez')).body).toEqual({ status: 'ok' });
    expect((await request(app).post('/services/printing').send({})).status).toBe(403);
  });

  it('starts without a client build (API only)', async () => {
    const res = await request(createApp({ clientDistDir: '/does/not/exist' })).get('/');
    expect(res.status).toBe(404);
  });

  it('allows Moyasar only on the payment pages', async () => {
    const app = createApp({ clientDistDir: dist });
    const pay = (await request(app).get('/pay/RZ-ABCD2345').set('Accept', 'text/html')).headers[
      'content-security-policy'
    ];
    const home = (await request(app).get('/').set('Accept', 'text/html')).headers[
      'content-security-policy'
    ];
    // ADR-052: the form's code is ours (bundled); only its API calls and the 3-D Secure form post leave the site.
    expect(pay).toContain("connect-src 'self' https://api.moyasar.com");
    expect(pay).toContain("form-action 'self' https://api.moyasar.com");
    expect(pay).toContain("script-src 'self';");
    expect(pay).toContain("style-src 'self';");
    expect(pay).not.toContain('cdn.');
    expect(pay).not.toContain('unsafe-inline');
    expect(home).not.toContain('moyasar');
  });

  // ADR-064: Apple Pay and STC Pay use the same Moyasar API host (merchant validation, intent fulfil, OTP). Apple's
  // script (applepay.cdn-apple.com, "1.latest", cannot be pinned) is deliberately NOT allowed: Safari's built-in
  // ApplePaySession is enough, and no unpinned outside code may run on the page that takes payments.
  it('the pay page policy has no Apple, Google or Samsung script host and no wildcard', async () => {
    const app = createApp({ clientDistDir: dist });
    const pay = (await request(app).get('/pay/RZ-ABCD2345').set('Accept', 'text/html')).headers[
      'content-security-policy'
    ];
    for (const host of ['apple.com', 'google.com', 'samsung.com', '*']) {
      expect(pay).not.toContain(host);
    }
  });

  it('the return page does not get the Moyasar policy', async () => {
    const app = createApp({ clientDistDir: dist });
    const csp = (await request(app).get('/pay/RZ-ABCD2345/return').set('Accept', 'text/html'))
      .headers['content-security-policy'];
    expect(csp).not.toContain('moyasar');
  });
});

// ADR-064: Apple fetches this exact URL from the exact hostname; without a file it is a normal 404 (never index.html).
describe('Apple Pay domain association file', () => {
  const PATH = '/.well-known/apple-developer-merchantid-domain-association';
  let folder;
  beforeAll(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ramz-applepay-'));
    fs.writeFileSync(path.join(folder, 'association'), 'abc123-moyasar-domain-file');
  });
  afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

  it('serves the configured file as plain text with no session cookie', async () => {
    const app = createApp({ applePayDomainFile: path.join(folder, 'association') });
    const res = await request(app).get(PATH);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.text).toBe('abc123-moyasar-domain-file');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('is a 404 when not configured', async () => {
    const res = await request(createApp({ applePayDomainFile: null })).get(PATH);
    expect(res.status).toBe(404);
  });

  it('refuses to start with a path that cannot be read', () => {
    expect(() => createApp({ applePayDomainFile: path.join(folder, 'missing') })).toThrow(
      /APPLE_PAY_DOMAIN_ASSOCIATION_FILE/,
    );
  });
});
