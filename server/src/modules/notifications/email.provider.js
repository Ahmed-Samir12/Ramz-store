import { config } from '../../config.js';
import { SEND_TIMEOUT_MS } from './email.policy.js';

// Every call to the email provider lives in this one file (ADR-040, ADR-041). Tests replace `fetch` or this module, so
// no test touches the network. Only the provider's message id comes back; the response body is never kept or logged
// (an error body can repeat the recipient's address).
//
//   sendEmail({ to, subject, html, text, idempotencyKey, tags }) -> { id }
//   throws ProviderError { status, name, retryAfterSeconds }   (status 0 = no HTTP answer: network, timeout)
//
// Resend: POST https://api.resend.com/emails, Bearer key, a User-Agent is required (403 without one), Idempotency-Key
// header (kept 24 h, at most 256 characters). Docs read 2026-12-07: api-reference/emails/send-email, .../errors,
// dashboard/emails/idempotency-keys. Tested against those docs only, NOT against the real service.

export class ProviderError extends Error {
  constructor({ status = 0, name = null, retryAfterSeconds = null } = {}) {
    super(`email provider request failed (${status || 'no answer'})`);
    this.name = 'ProviderError';
    this.status = status;
    this.providerName = name; // Resend's error `name`, for example "rate_limit_exceeded"
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const USER_AGENT = 'ramz-booking/0.2 (+email-outbox)';
const RESEND_ID = /^[A-Za-z0-9-]{1,100}$/;
const ERROR_NAME = /^[a-z_]{1,40}$/;

// Retry-After in seconds, or null. The HTTP-date form is ignored (the backoff covers it).
export function parseRetryAfter(value) {
  if (typeof value !== 'string' || !/^\d{1,7}$/.test(value.trim())) return null;
  return Number(value.trim());
}

// Only the error `name` is read from the body, and only when it looks like one; the message is ignored.
async function errorName(response) {
  try {
    const body = await response.json();
    return typeof body?.name === 'string' && ERROR_NAME.test(body.name) ? body.name : null;
  } catch {
    return null;
  }
}

export async function sendEmail(
  { to, subject, html, text, idempotencyKey, tags },
  settings = config.email,
) {
  if (!settings.enabled) throw new ProviderError({ status: 0, name: 'provider_not_configured' });

  let response;
  try {
    response = await fetch(`${settings.apiBase}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: settings.from,
        to: [to],
        subject,
        html,
        text,
        ...(settings.replyTo ? { reply_to: settings.replyTo } : {}),
        tags,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      redirect: 'error',
    });
  } catch {
    // DNS, refused connection, TLS, timeout: we do not know whether Resend got it. The key makes a retry safe.
    throw new ProviderError({ status: 0 });
  }

  if (!response.ok) {
    throw new ProviderError({
      status: response.status,
      name: await errorName(response),
      retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after')),
    });
  }

  let body;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  // A 2xx without a readable id: Resend accepted the email. Record it as sent without an id rather than retrying (a
  // retry inside 24 h would get the same answer anyway).
  const id = typeof body?.id === 'string' && RESEND_ID.test(body.id) ? body.id : null;
  return { id };
}
