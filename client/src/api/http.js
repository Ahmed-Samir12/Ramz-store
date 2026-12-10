import { ApiError } from './ApiError.js';

// How the React app talks to the server:  api.get('/catalog'),  api.post('/bookings', { ... })
//  - Cookies are sent automatically (same site). Nothing is stored in the browser by us.
//  - Every POST, PUT, PATCH and DELETE needs a CSRF token. It is fetched once from /api/v1/csrf,
//    kept in memory, and sent in the X-CSRF-Token header. If the server rejects it
//    (for example the session expired) we get a new one and try once more.
//  - A failed call throws an ApiError with an Arabic message you can show to the user.

const NETWORK_MESSAGE = 'تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.';
const GENERIC_MESSAGE = 'حدث خطأ غير متوقع. حاول مرة أخرى لاحقاً.';
// 502/503/504 without our JSON: Nginx answered because the app is restarting, down or in maintenance (T8.8).
const UNAVAILABLE_MESSAGE = 'الخدمة غير متاحة مؤقتاً. حاول مرة أخرى بعد دقائق.';
const UNAVAILABLE = new Set([502, 503, 504]);

let csrfToken = null;
let tokenRequest = null; // so several calls at once ask for the token only once

// Sends one request and returns { res, data }. Does not throw for HTTP errors.
async function send(method, path, body, extraHeaders = {}) {
  const headers = { Accept: 'application/json', ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (cause) {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: NETWORK_MESSAGE, cause });
  }
  const data = await res.json().catch(() => null); // some answers have no JSON body
  return { res, data };
}

function toApiError(res, data) {
  const error = data?.error ?? {};
  const unavailable = !error.code && UNAVAILABLE.has(res.status);
  return new ApiError({
    status: res.status,
    code: error.code ?? (unavailable ? 'SERVICE_UNAVAILABLE' : 'HTTP_ERROR'),
    message: error.message ?? (unavailable ? UNAVAILABLE_MESSAGE : GENERIC_MESSAGE),
    requestId: error.requestId,
    details: error.details,
  });
}

async function getCsrfToken(forceNew = false) {
  if (forceNew) csrfToken = null;
  if (!csrfToken) {
    tokenRequest ??= send('GET', '/csrf')
      .then(({ res, data }) => {
        if (!res.ok) throw toApiError(res, data);
        csrfToken = data.csrfToken;
      })
      .finally(() => {
        tokenRequest = null;
      });
    await tokenRequest;
  }
  return csrfToken;
}

// `extraHeaders` is for headers that belong to one call, for example the booking's Idempotency-Key.
async function request(method, path, body, extraHeaders = {}, isRetry = false) {
  const changesData = method !== 'GET' && method !== 'HEAD';
  const headers = {
    ...extraHeaders,
    ...(changesData ? { 'X-CSRF-Token': await getCsrfToken() } : {}),
  };

  const { res, data } = await send(method, path, body, headers);
  if (res.ok) return data;

  if (changesData && !isRetry && res.status === 403 && data?.error?.code === 'CSRF_INVALID') {
    await getCsrfToken(true);
    return request(method, path, body, extraHeaders, true);
  }
  throw toApiError(res, data);
}

// Requests the browser makes on its own (timed refreshes, heartbeats) say so. The server does not count them as the
// person being active, so an admin tab left open still logs out after 2 idle hours (T8.1).
const BACKGROUND = { 'X-Ramz-Background': '1' };

export const api = {
  get: (path, { background = false } = {}) =>
    background ? request('GET', path, undefined, BACKGROUND) : request('GET', path),
  background: { post: (path, body = {}) => request('POST', path, body, BACKGROUND) },
  post: (path, body = {}, headers) => request('POST', path, body, headers),
  put: (path, body = {}) => request('PUT', path, body),
  patch: (path, body = {}) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
};

// Login and change-password answer with a NEW token (the session id changed, so the old one is dead).
export function setCsrfToken(token) {
  csrfToken = token ?? null;
}

// After logout: the next POST fetches a token for the new, anonymous session.
export function clearCsrfToken() {
  csrfToken = null;
}

// For tests: forget the saved token.
export function forgetCsrfToken() {
  csrfToken = null;
  tokenRequest = null;
}
