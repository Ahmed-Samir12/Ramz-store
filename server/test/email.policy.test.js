import { describe, expect, it } from 'vitest';
import {
  LEASE_MINUTES,
  MAX_ATTEMPTS,
  MAX_BACKOFF_MINUTES,
  SEND_TIMEOUT_MS,
  backoffMinutes,
  classify,
  errorCode,
  idempotencyKey,
  retryDelayMinutes,
} from '../src/modules/notifications/email.policy.js';

describe('email policy (T5.4)', () => {
  it('backs off 1, 2, 4 ... minutes and stops growing at the cap', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map(backoffMinutes)).toEqual([
      1, 2, 4, 8, 16, 32, 64, 120, 120, 120,
    ]);
    expect(backoffMinutes(0)).toBe(1);
  });

  it('keeps every retry inside the provider idempotency window (24 h)', () => {
    let minutes = 0;
    for (let a = 1; a < MAX_ATTEMPTS; a += 1) minutes += retryDelayMinutes(a, 7200);
    // + a lease per attempt in the worst case (a crash on every attempt)
    expect(minutes + MAX_ATTEMPTS * LEASE_MINUTES).toBeLessThan(24 * 60);
    expect(SEND_TIMEOUT_MS).toBeLessThan(LEASE_MINUTES * 60 * 1000);
  });

  it('honours a longer Retry-After, but never beyond the cap', () => {
    expect(retryDelayMinutes(1, 90)).toBe(2);
    expect(retryDelayMinutes(1, null)).toBe(1);
    expect(retryDelayMinutes(3, 10)).toBe(4);
    expect(retryDelayMinutes(1, 10 ** 9)).toBe(MAX_BACKOFF_MINUTES);
    expect(retryDelayMinutes(1, Number.NaN)).toBe(1);
  });

  it.each([
    [{ status: 0 }, 'transient'],
    [{ status: 429, name: 'rate_limit_exceeded' }, 'transient'],
    [{ status: 500 }, 'transient'],
    [{ status: 503 }, 'transient'],
    [{ status: 409, name: 'concurrent_idempotent_requests' }, 'transient'],
    [{ status: 409, name: 'invalid_idempotent_request' }, 'idempotency'],
    [{ status: 401, name: 'missing_api_key' }, 'config'],
    [{ status: 403, name: 'invalid_api_key' }, 'config'],
    [{ status: 400, name: 'validation_error' }, 'permanent'],
    [{ status: 422, name: 'invalid_parameter' }, 'permanent'],
    [{ status: 404 }, 'permanent'],
  ])('classifies %j as %s', (failure, expected) => {
    expect(classify(failure)).toBe(expected);
  });

  it('builds short error codes that never repeat a provider message', () => {
    expect(errorCode({ status: 503 })).toBe('HTTP_503');
    expect(errorCode({ status: 0 })).toBe('NETWORK');
    expect(errorCode({ status: 422, name: 'invalid_parameter' })).toBe(
      'HTTP_422_INVALID_PARAMETER',
    );
    expect(errorCode({ status: 422, name: 'x@example.com is bad' })).toBe('HTTP_422');
    expect(errorCode({ status: 422, name: 'a'.repeat(80) })).toBe('HTTP_422');
  });

  it('uses one stable key per outbox row', () => {
    expect(idempotencyKey(42)).toBe('ramz-email-42');
    expect(idempotencyKey(42)).toBe(idempotencyKey(42));
    expect(idempotencyKey(2 ** 31).length).toBeLessThanOrEqual(256);
  });
});
