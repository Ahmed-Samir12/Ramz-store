import { describe, expect, it } from 'vitest';
import {
  bucketLabel,
  formatDuration,
  formatPercent,
  periodDelta,
  periodLabel,
  statusLabel,
} from './statistics.js';

describe('statistics display helpers', () => {
  it('formats durations without inventing a value', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(45 * 60)).toBe('45 د');
    expect(formatDuration(2 * 3600 + 10 * 60)).toBe('2 س 10 د');
    expect(formatDuration(3 * 3600)).toBe('3 س');
    expect(formatDuration(27 * 3600)).toBe('1 ي 3 س');
  });

  it('shows "—" for an unknown rate, never 0%', () => {
    expect(formatPercent(null)).toBe('—');
    expect(formatPercent(1)).toContain('100');
    expect(formatPercent(1 / 3)).toContain('33');
  });

  it('compares with the previous period only when that is honest', () => {
    expect(periodDelta(10, 0)).toBeNull();
    expect(periodDelta(10, undefined)).toBeNull();
    expect(periodDelta(15, 10)).toBeCloseTo(0.5);
    expect(periodDelta(5, 10)).toBeCloseTo(-0.5);
  });

  it('labels Riyadh calendar buckets without a timezone shift', () => {
    expect(bucketLabel('2025-03-01')).toMatch(/1/);
    expect(bucketLabel('2025-03-01', 'month')).toMatch(/2025/);
    expect(bucketLabel('2025-03-02', 'week')).toMatch(/^أسبوع/);
    expect(bucketLabel('nonsense')).toBe('nonsense');
  });

  it('names every status and the periods', () => {
    expect(statusLabel('TIMED_OUT')).toBe('انتهت المهلة');
    expect(statusLabel('NEW_ONE')).toBe('NEW_ONE');
    expect(periodLabel('30d')).toBe('آخر 30 يوماً');
    expect(periodLabel('custom')).toBe('فترة مخصصة');
  });
});
