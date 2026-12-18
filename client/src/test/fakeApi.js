import { vi } from 'vitest';
import { forgetCsrfToken } from '../api/http.js';

// A fake server for page tests. Give it the answers by "METHOD /path" (the path without /api/v1):
//   const server = fakeApi({ 'GET /catalog': { categories: [] }, 'POST /admin/services': [201, { service: {} }] });
// An answer is a body (status 200), a [status, body] pair, or a function (url, body) => either of those (or a Promise
// of either, to hold the request open and test a busy state).
// `server.calls` lists the requests made, as { method, path, body }. GET /csrf is answered automatically.
export function fakeApi(routes = {}) {
  forgetCsrfToken();
  const calls = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      const method = options.method ?? 'GET';
      const path = String(url).replace(/^\/api\/v1/, '');
      const body = options.body ? JSON.parse(options.body) : undefined;
      if (path !== '/csrf') calls.push({ method, path, body, headers: options.headers ?? {} });

      let answer = path === '/csrf' ? { csrfToken: 'test-token' } : routes[`${method} ${path}`];
      if (typeof answer === 'function') answer = await answer(path, body); // may be async (a pending server)
      if (answer === undefined) {
        answer = [404, { error: { code: 'NOT_FOUND', message: 'غير موجود' } }];
      }
      const [status, json] = Array.isArray(answer) ? answer : [200, answer];
      return new Response(JSON.stringify(json), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  return { calls };
}
