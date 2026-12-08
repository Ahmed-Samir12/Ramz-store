import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ProviderError,
  parseRetryAfter,
  sendEmail,
} from '../src/modules/notifications/email.provider.js';

// The Resend adapter (T5.5) against a stubbed fetch: request shape and error mapping. No network. This checks what we
// SEND matches Resend's documented API; it cannot prove what Resend does with it.
const settings = {
  transport: 'resend',
  enabled: true,
  apiKey: 're_test_key_123456',
  from: 'مكتبة الرمز <no-reply@ramz.example>',
  replyTo: 'support@ramz.example',
  apiBase: 'https://api.resend.com',
};
const message = {
  to: 'c@example.com',
  subject: 'تأكيد',
  html: '<p>x</p>',
  text: 'x',
  idempotencyKey: 'ramz-email-7',
  tags: [{ name: 'kind', value: 'booking_confirmed' }],
};
const reply = (status, body, headers = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

async function failure(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected a failure');
}

describe('Resend adapter (T5.5)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the documented request and returns only the id', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(reply(200, { id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await sendEmail(message, settings)).toEqual({
      id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer re_test_key_123456',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'ramz-email-7',
    });
    expect(init.headers['User-Agent']).toMatch(/^ramz-booking\//);
    expect(JSON.parse(init.body)).toEqual({
      from: settings.from,
      to: ['c@example.com'],
      subject: 'تأكيد',
      html: '<p>x</p>',
      text: 'x',
      reply_to: 'support@ramz.example',
      tags: message.tags,
    });
  });

  it('leaves reply_to out when it is not set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { id: 'abc' }));
    vi.stubGlobal('fetch', fetchMock);
    await sendEmail(message, { ...settings, replyTo: null });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('reply_to');
  });

  it('maps an HTTP error to status, a safe name and Retry-After, never the message', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          reply(
            429,
            { name: 'rate_limit_exceeded', message: 'c@example.com too fast' },
            { 'retry-after': '30' },
          ),
        ),
    );
    const err = await failure(sendEmail(message, settings));
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({
      status: 429,
      providerName: 'rate_limit_exceeded',
      retryAfterSeconds: 30,
    });
    expect(err.message).not.toContain('example.com');
  });

  it('ignores an error name that does not look like one, and a body that is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(422, { name: 'Bad <x@example.com>' })));
    expect(await failure(sendEmail(message, settings))).toMatchObject({
      status: 422,
      providerName: null,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>502</html>', { status: 502 })),
    );
    expect(await failure(sendEmail(message, settings))).toMatchObject({
      status: 502,
      providerName: null,
    });
  });

  it('turns a network failure or a timeout into status 0 (outcome unknown)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    expect(await failure(sendEmail(message, settings))).toMatchObject({ status: 0 });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError')),
    );
    expect(await failure(sendEmail(message, settings))).toMatchObject({ status: 0 });
  });

  it('accepts a 2xx without a usable id as sent, with a null id', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, { id: 'x y' })));
    expect(await sendEmail(message, settings)).toEqual({ id: null });
  });

  it('refuses to send when email is not configured, without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await failure(sendEmail(message, { ...settings, enabled: false }))).toMatchObject({
      status: 0,
      providerName: 'provider_not_configured',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads Retry-After in seconds only', () => {
    expect(parseRetryAfter('120')).toBe(120);
    expect(parseRetryAfter(' 5 ')).toBe(5);
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT')).toBeNull();
    expect(parseRetryAfter('-1')).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });
});
