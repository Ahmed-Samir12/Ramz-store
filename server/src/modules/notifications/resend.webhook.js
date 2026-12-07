import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

// Resend signs webhooks with Svix (ADR-041; docs read 2026-12-07: dashboard/webhooks/verify-webhooks-requests and
// docs.svix.com "verifying manually"). Pure: no database, no clock of its own. Implemented with node:crypto instead of
// the `svix` package: about 30 lines, no new dependency.
//
//   signed content = `${svix-id}.${svix-timestamp}.${raw body}`
//   key            = base64-decode(secret without "whsec_")
//   svix-signature = space-separated list of "v1,<base64 HMAC-SHA256>" (several during a secret rotation)

// Svix does not publish a tolerance in Resend's docs; Svix's own libraries use 5 minutes. A replay older than this is
// refused; a replay inside it is stopped by the svix-id dedupe in webhook_events.
export const TOLERANCE_SECONDS = 5 * 60;

const EVENT_ID = /^[A-Za-z0-9_-]{1,100}$/;
const TIMESTAMP = /^\d{1,12}$/;

// 'ok' | 'missing_headers' | 'bad_timestamp' | 'bad_signature'
export function verifySignature({ id, timestamp, signature, rawBody, secret, nowSeconds }) {
  if (typeof id !== 'string' || typeof timestamp !== 'string' || typeof signature !== 'string') {
    return 'missing_headers';
  }
  if (!EVENT_ID.test(id) || !TIMESTAMP.test(timestamp) || signature.length > 2000) {
    return 'missing_headers';
  }
  if (Math.abs(nowSeconds - Number(timestamp)) > TOLERANCE_SECONDS) return 'bad_timestamp';
  if (!Buffer.isBuffer(rawBody) || typeof secret !== 'string' || !secret.startsWith('whsec_')) {
    return 'bad_signature';
  }

  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest();

  for (const part of signature.split(' ')) {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value) continue;
    const given = Buffer.from(value, 'base64');
    if (given.length === expected.length && timingSafeEqual(given, expected)) return 'ok';
  }
  return 'bad_signature';
}

// The part of an event we use. Everything else (including the addresses Resend repeats in `data.to`) is ignored: the
// address to suppress comes from OUR outbox row, found by the message id.
export const resendEvent = z.object({
  type: z.string().max(60),
  data: z
    .object({
      email_id: z.string().regex(/^[A-Za-z0-9-]{1,100}$/),
      bounce: z.object({ type: z.string().max(40).optional() }).optional(),
    })
    .optional(),
});
