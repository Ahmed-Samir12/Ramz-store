import { describe, expect, it } from 'vitest';
import { emailReason, formatMinutes } from './notifications.js';

describe('formatMinutes', () => {
  it.each([
    [null, '—'],
    [undefined, '—'],
    [Number.NaN, '—'],
    [0, '0 دقيقة'],
    [42.5, '43 دقيقة'],
    [60, '1 ساعة'],
    [95, '1 ساعة و35 دقيقة'],
    [24 * 60, '1 يوم'],
    [50 * 60 + 5, '2 يوم و2 ساعة'],
    [-3, '0 دقيقة'],
  ])('%j -> %s', (input, expected) => {
    expect(formatMinutes(input)).toBe(expected);
  });
});

describe('emailReason (T5.6)', () => {
  it('names each reason and has a fallback', () => {
    expect(emailReason('BOUNCED')).toBe('البريد مرتجع');
    expect(emailReason('COMPLAINED')).toBe('شكوى رسائل مزعجة');
    expect(emailReason('NEW_THING')).toBe('مشكلة في البريد');
  });
});
