import nodemailer from 'nodemailer';
import { config } from '../../config.js';
import { SEND_TIMEOUT_MS } from './email.policy.js';

// Every call that sends an email lives in this one file (ADR-040, ADR-044). Two transports, chosen by NODE_ENV in
// config.js: Resend in production, SMTP (Nodemailer to a sandbox such as Mailtrap) in development. Tests replace
// `fetch` or `nodemailer`, so no test touches the network. Only Resend's message id comes back; a response or an SMTP
// error text is never kept or logged (it can repeat the recipient's address).
//
//   sendEmail({ to, subject, html, text, idempotencyKey, tags }) -> { id }
//   throws ProviderError { status, name, retryAfterSeconds }   (status 0 = no answer: network, timeout)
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

export async function sendEmail(message, settings = config.email) {
  if (!settings.enabled) throw new ProviderError({ status: 0, name: 'provider_not_configured' });
  return settings.transport === 'smtp'
    ? sendWithSmtp(message, settings)
    : sendWithResend(message, settings);
}

async function sendWithResend({ to, subject, html, text, idempotencyKey, tags }, settings) {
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

// ---- SMTP, development only (ADR-044) -------------------------------------------------------------------------------
// No idempotency key exists in SMTP: a retry after an unknown outcome can deliver twice. Acceptable in a sandbox inbox,
// and the reason production uses Resend.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
let cached = { key: null, transporter: null };

function transporterFor(smtp) {
  const key = `${smtp.host}:${smtp.port}:${smtp.user ?? ''}`;
  if (cached.key !== key) {
    cached = {
      key,
      transporter: nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465, // implicit TLS on 465; other ports upgrade with STARTTLS
        requireTLS: !LOCAL_HOSTS.has(smtp.host), // never send the password in clear to a remote host
        ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass } } : {}),
        connectionTimeout: SEND_TIMEOUT_MS,
        greetingTimeout: SEND_TIMEOUT_MS,
        socketTimeout: SEND_TIMEOUT_MS,
      }),
    };
  }
  return cached.transporter;
}

// SMTP failures in the same shape as Resend's, so email.policy.js decides for both:
//   wrong user or password            -> 401 'smtp_auth'      (config: stop the run, error log)
//   5xx reply (mailbox refused, ...)  -> 422 'smtp_rejected'  (permanent: FAILED for a person)
//   4xx reply (try again later)       -> 503 'smtp_try_later' (transient: retry with backoff)
//   no reply (DNS, refused, timeout)  -> 0                    (transient)
export function smtpFailure(err) {
  if (err?.code === 'EAUTH') return { status: 401, name: 'smtp_auth' };
  const reply = Number(err?.responseCode);
  if (reply >= 500 && reply < 600) return { status: 422, name: 'smtp_rejected' };
  if (reply >= 400 && reply < 500) return { status: 503, name: 'smtp_try_later' };
  return { status: 0, name: null };
}

async function sendWithSmtp({ to, subject, html, text }, settings) {
  try {
    await transporterFor(settings.smtp).sendMail({
      from: settings.from,
      to,
      subject,
      html,
      text,
      ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
    });
  } catch (err) {
    throw new ProviderError(smtpFailure(err));
  }
  return { id: null }; // provider_message_id is for Resend's dashboard; the sandbox has its own inbox view
}
