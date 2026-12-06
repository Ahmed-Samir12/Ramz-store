import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, backoffMinutes, judge } from '../src/modules/refunds/refunds.policy.js';

const gp = (over = {}) => ({
  id: 'g1',
  status: 'paid',
  amount: 500,
  currency: 'SAR',
  refundedHalalas: 0,
  paymentId: null,
  ...over,
});

describe('judge (what to do with a payment Moyasar shows us)', () => {
  it('a paid payment with nothing returned is refundable', () => {
    expect(judge(gp(), 500)).toBe('refund');
    expect(judge(gp({ status: 'captured' }), 500)).toBe('refund');
  });

  it('a payment Moyasar already shows as refunded is done: no second refund', () => {
    expect(judge(gp({ status: 'refunded', refundedHalalas: 500 }), 500)).toBe('done');
    expect(judge(gp({ status: 'refunded' }), 500)).toBe('done');
    expect(judge(gp({ status: 'paid', refundedHalalas: 500 }), 500)).toBe('done');
  });

  it('a part-refunded payment needs a human (paying the full amount again would overpay)', () => {
    expect(judge(gp({ refundedHalalas: 200 }), 500)).toEqual({ stop: 'GATEWAY_PARTLY_REFUNDED' });
  });

  it('never refunds more than was charged', () => {
    expect(judge(gp({ amount: 300 }), 500)).toEqual({ stop: 'REFUND_EXCEEDS_CHARGE' });
  });

  it('refuses another currency and every state that is not paid', () => {
    expect(judge(gp({ currency: 'USD' }), 500)).toEqual({ stop: 'GATEWAY_CURRENCY_NOT_SAR' });
    for (const status of ['initiated', 'failed', 'authorized', 'voided', 'verified']) {
      expect(judge(gp({ status }), 500)).toEqual({
        stop: `GATEWAY_STATUS_${status.toUpperCase()}`,
      });
    }
  });
});

describe('backoff', () => {
  it('doubles from 10 minutes and is capped at 6 hours', () => {
    expect([1, 2, 3, 4, 5].map(backoffMinutes)).toEqual([10, 20, 40, 80, 160]);
    expect(backoffMinutes(20)).toBe(360);
    expect(backoffMinutes(0)).toBe(10);
  });

  it('gives up after a bounded number of attempts', () => {
    expect(MAX_ATTEMPTS).toBeGreaterThanOrEqual(3);
    expect(MAX_ATTEMPTS).toBeLessThanOrEqual(10);
  });
});
