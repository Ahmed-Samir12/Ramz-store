import { describe, expect, it } from 'vitest';
import { formatMinutes } from './notifications.js';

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
