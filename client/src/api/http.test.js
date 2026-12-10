import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './ApiError.js';
import { api, clearCsrfToken, forgetCsrfToken, setCsrfToken } from './http.js';

// A fake server answer in JSON.
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const csrfRejected = () => jsonResponse({ error: { code: 'CSRF_INVALID', message: 'x' } }, 403);

// Replaces the browser's fetch with a fake for the test.
function fakeFetch(handler) {
  const fetchMock = vi.fn(async (url, options) => handler(url, options));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  forgetCsrfToken();
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('sends GET requests without a CSRF token', async () => {
    const fetchMock = fakeFetch(() => jsonResponse({ ok: true }));
    await expect(api.get('/catalog')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/catalog');
    expect(options.credentials).toBe('same-origin');
    expect(options.headers['X-CSRF-Token']).toBeUndefined();
  });

  it('fetches a CSRF token before the first POST and sends it as a header', async () => {
    const fetchMock = fakeFetch((url) =>
      url === '/api/v1/csrf'
        ? jsonResponse({ csrfToken: 'tok-1' })
        : jsonResponse({ created: true }, 201),
    );
    await expect(api.post('/tickets', { a: 1 })).resolves.toEqual({ created: true });
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      '/api/v1/csrf',
      '/api/v1/tickets',
    ]);
    const options = fetchMock.mock.calls[1][1];
    expect(options.headers['X-CSRF-Token']).toBe('tok-1');
    expect(options.headers['Content-Type']).toBe('application/json');
    expect(options.body).toBe(JSON.stringify({ a: 1 }));
  });

  it('asks for the token only once, even for parallel requests', async () => {
    const fetchMock = fakeFetch((url) =>
      url === '/api/v1/csrf' ? jsonResponse({ csrfToken: 'tok-1' }) : jsonResponse({ ok: true }),
    );
    await Promise.all([api.post('/a'), api.post('/b'), api.post('/c')]);
    expect(fetchMock.mock.calls.filter((call) => call[0] === '/api/v1/csrf')).toHaveLength(1);
  });

  it('gets a new token and tries once more when the server rejects the token', async () => {
    let tokens = 0;
    let posts = 0;
    const fetchMock = fakeFetch((url) => {
      if (url === '/api/v1/csrf') return jsonResponse({ csrfToken: `tok-${++tokens}` });
      posts += 1;
      return posts === 1 ? csrfRejected() : jsonResponse({ ok: true });
    });
    await expect(api.post('/tickets')).resolves.toEqual({ ok: true });
    expect(tokens).toBe(2);
    expect(fetchMock.mock.calls.at(-1)[1].headers['X-CSRF-Token']).toBe('tok-2');
  });

  it('gives up after one retry', async () => {
    const fetchMock = fakeFetch((url) =>
      url === '/api/v1/csrf' ? jsonResponse({ csrfToken: 't' }) : csrfRejected(),
    );
    await expect(api.post('/tickets')).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' });
    expect(fetchMock.mock.calls.filter((call) => call[0] === '/api/v1/tickets')).toHaveLength(2);
  });

  it('turns server errors into an ApiError with the Arabic message, code, request id and details', async () => {
    fakeFetch(() =>
      jsonResponse(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'تحقق من البيانات',
            requestId: 'req-9',
            details: [{ path: 'phone', code: 'invalid_format' }],
          },
        },
        400,
      ),
    );
    const error = await api.get('/x').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'تحقق من البيانات',
      requestId: 'req-9',
    });
    expect(error.details).toEqual([{ path: 'phone', code: 'invalid_format' }]);
  });

  it('copes with an error answer that is not JSON', async () => {
    // 500: a 502/503/504 page now gets its own message (see 'answers from Nginx' below)
    fakeFetch(() => new Response('<html>server error</html>', { status: 500 }));
    const error = await api.get('/x').catch((e) => e);
    expect(error).toMatchObject({ status: 500, code: 'HTTP_ERROR' });
    expect(error.message).toContain('حدث خطأ');
    expect(error.message).not.toContain('html');
  });

  it('reports a network failure with an Arabic message', async () => {
    fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const error = await api.get('/x').catch((e) => e);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
    expect(error.message).toContain('تعذّر الاتصال');
  });
});

describe('setCsrfToken', () => {
  it('uses the token handed over by login without asking /csrf', async () => {
    const fetchMock = fakeFetch(() => jsonResponse({ ok: true }));
    setCsrfToken('from-login');
    await api.post('/x', {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers['X-CSRF-Token']).toBe('from-login');
  });

  it('asks for a new token after clearCsrfToken (logout)', async () => {
    const fetchMock = fakeFetch((url) =>
      url === '/api/v1/csrf' ? jsonResponse({ csrfToken: 'fresh' }) : jsonResponse({ ok: true }),
    );
    setCsrfToken('old');
    clearCsrfToken();
    await api.post('/x', {});
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/csrf');
  });
});

// T8.1: the server ends an idle admin session after 30 minutes; background refreshes must say they are background.
describe('background requests (admin idle timeout)', () => {
  it('marks only requests that ask for it', async () => {
    const fetchMock = fakeFetch((url) =>
      url.endsWith('/csrf') ? jsonResponse({ csrfToken: 't' }) : jsonResponse({ ok: true }),
    );
    await api.get('/admin/tickets');
    await api.get('/admin/tickets', { background: true });
    await api.background.post('/staff/heartbeat');
    const headersFor = (i) => fetchMock.mock.calls[i][1].headers;
    expect(headersFor(0)['X-Ramz-Background']).toBeUndefined();
    expect(headersFor(1)['X-Ramz-Background']).toBe('1');
    const post = fetchMock.mock.calls.find(
      ([url, o]) => url.endsWith('/heartbeat') && o.method === 'POST',
    );
    expect(post[1].headers['X-Ramz-Background']).toBe('1');
    expect(post[1].headers['X-CSRF-Token']).toBe('t');
  });
});

describe('answers from Nginx instead of the app (T8.8)', () => {
  it.each([502, 503, 504])(
    '%i with an HTML page becomes SERVICE_UNAVAILABLE with a clear message',
    async (status) => {
      fakeFetch(
        () => new Response('<html>…</html>', { status, headers: { 'Content-Type': 'text/html' } }),
      );
      const error = await api.get('/catalog').catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status, code: 'SERVICE_UNAVAILABLE' });
      expect(error.message).toMatch(/غير متاحة مؤقتاً/);
    },
  );

  it("keeps the app's own code when a 503 carries our JSON", async () => {
    fakeFetch(() => jsonResponse({ error: { code: 'MAINTENANCE', message: 'm' } }, 503));
    await expect(api.get('/catalog')).rejects.toMatchObject({ code: 'MAINTENANCE', message: 'm' });
  });

  it('other errors without JSON keep the generic message', async () => {
    fakeFetch(() => new Response('oops', { status: 500 }));
    await expect(api.get('/catalog')).rejects.toMatchObject({ code: 'HTTP_ERROR' });
  });
});
