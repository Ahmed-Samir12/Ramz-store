import { describe, expect, it } from 'vitest';
import { needsAPerson, refundReason } from './refunds.js';

describe('refund reasons', () => {
  it('explains the known codes in Arabic', () => {
    expect(refundReason('GATEWAY_PARTLY_REFUNDED')).toMatch(/جزء/);
    expect(refundReason('AMOUNT_MISSING')).toMatch(/غير مسجل/);
  });

  it('explains an HTTP status and a gateway status without inventing text', () => {
    expect(refundReason('HTTP_503')).toBe('رفضت البوابة الطلب (503)');
    expect(refundReason('GATEWAY_STATUS_FAILED')).toContain('failed');
  });

  it('shows an unknown code as it is, and a missing code as unknown', () => {
    expect(refundReason('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(refundReason(null)).toBe('غير معروف');
  });

  it('knows which codes need a person before a retry can help', () => {
    expect(needsAPerson('GATEWAY_PARTLY_REFUNDED')).toBe(true);
    expect(needsAPerson('GATEWAY_STATUS_FAILED')).toBe(true);
    expect(needsAPerson('HTTP_503')).toBe(false);
    expect(needsAPerson(null)).toBe(false);
  });
});
