import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  TOLERANCE_SECONDS,
  resendEvent,
  verifySignature,
} from '../src/modules/notifications/resend.webhook.js';

// Svix's published example (docs.svix.com, "Verifying webhooks manually"): an independent check of the construction.
const SVIX = {
  secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
  id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
  timestamp: '1614265330',
  rawBody: Buffer.from('{"test": 2432232314}'),
  signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
};
const at = (input, over = {}) => ({ ...input, nowSeconds: Number(input.timestamp), ...over });

function sign(secret, id, timestamp, rawBody) {
  const key = Buffer.from(secret.slice(6), 'base64');
  return createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest('base64');
}

describe('Resend (Svix) webhook signature (T5.5)', () => {
  it("accepts Svix's published example", () => {
    expect(verifySignature(at(SVIX))).toBe('ok');
  });

  it('accepts any valid signature in a rotation list', () => {
    expect(verifySignature(at(SVIX, { signature: `v1,AAAA ${SVIX.signature} v2,zzz` }))).toBe('ok');
  });

  it.each([
    ['a changed body', { rawBody: Buffer.from('{"test": 2432232315}') }],
    ['a changed id', { id: 'msg_p5jXN8AQM9LWM0D4loKWxJel' }],
    ['another secret', { secret: 'whsec_' + Buffer.from('x'.repeat(24)).toString('base64') }],
    ['a v0 signature', { signature: SVIX.signature.replace('v1,', 'v0,') }],
    ['a truncated signature', { signature: SVIX.signature.slice(0, -4) }],
    ['an empty signature', { signature: '' }],
    ['a secret without prefix', { secret: SVIX.secret.slice(6) }],
  ])('refuses %s', (_, over) => {
    expect(verifySignature(at(SVIX, over))).toBe('bad_signature');
  });

  it('refuses a timestamp outside the tolerance, either way', () => {
    const now = Number(SVIX.timestamp);
    expect(verifySignature(at(SVIX, { nowSeconds: now + TOLERANCE_SECONDS }))).toBe('ok');
    expect(verifySignature(at(SVIX, { nowSeconds: now + TOLERANCE_SECONDS + 1 }))).toBe(
      'bad_timestamp',
    );
    expect(verifySignature(at(SVIX, { nowSeconds: now - TOLERANCE_SECONDS - 1 }))).toBe(
      'bad_timestamp',
    );
  });

  it('a re-signed timestamp is only valid with the secret', () => {
    const ts = String(Number(SVIX.timestamp) + 3600);
    const forged = `v1,${sign(SVIX.secret, SVIX.id, ts, SVIX.rawBody)}`;
    expect(
      verifySignature(at(SVIX, { timestamp: ts, signature: forged, nowSeconds: Number(ts) })),
    ).toBe('ok');
    expect(verifySignature(at(SVIX, { timestamp: ts, nowSeconds: Number(ts) }))).toBe(
      'bad_signature',
    );
  });

  it.each([
    ['no id', { id: undefined }],
    ['no timestamp', { timestamp: undefined }],
    ['no signature', { signature: undefined }],
    ['an id with odd characters', { id: 'msg_1\r\nX' }],
    ['a non-numeric timestamp', { timestamp: '1614265330.5' }],
    ['an oversized signature', { signature: 'v1,' + 'A'.repeat(3000) }],
  ])('refuses %s as missing headers', (_, over) => {
    expect(verifySignature({ ...SVIX, nowSeconds: 1614265330, ...over })).toBe('missing_headers');
  });

  it('reads only the fields we use from an event', () => {
    const ok = resendEvent.safeParse({
      type: 'email.bounced',
      created_at: '2026-12-07T10:00:00.000Z',
      data: {
        email_id: '4ef9a417-02e9-4d39-ad75-9611e0fcc33c',
        to: ['x@example.com'],
        bounce: { type: 'Permanent', subType: 'General' },
      },
    });
    expect(ok.success).toBe(true);
    expect(ok.data.data).toEqual({
      email_id: '4ef9a417-02e9-4d39-ad75-9611e0fcc33c',
      bounce: { type: 'Permanent' },
    });
    expect(
      resendEvent.safeParse({ type: 'email.bounced', data: { email_id: "x'; DROP" } }).success,
    ).toBe(false);
  });
});
