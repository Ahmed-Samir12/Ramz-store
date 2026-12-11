import { describe, expect, it } from 'vitest';
import {
  bucketLabel,
  formatDuration,
  formatPercent,
  periodDelta,
  periodLabel,
  periodQuery,
  riyadhToday,
  sameSelection,
  statusLabel,
  validateRange,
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

describe('custom periods (ADR-047)', () => {
  const today = '2026-12-08';

  it('checks a range like the server does', () => {
    expect(validateRange('2026-11-01', '2026-11-30', today)).toBeNull();
    expect(validateRange('2026-12-08', '2026-12-08', today)).toBeNull(); // one day, today
    expect(validateRange('', '2026-11-30', today)).toBe('missing');
    expect(validateRange('2026-11-30', '2026-11-01', today)).toBe('order');
    expect(validateRange('2026-11-01', '2026-12-09', today)).toBe('in_future');
    expect(validateRange('2025-12-08', '2026-12-08', today)).toBeNull(); // 366 days: allowed
    expect(validateRange('2025-12-07', '2026-12-08', today)).toBe('too_long'); // 367 days
    expect(validateRange('2026-09-10', '2026-12-08', today, 90)).toBeNull(); // 90 days with a 90-day cap
    expect(validateRange('2026-09-09', '2026-12-08', today, 90)).toBe('too_long'); // 91 days
  });

  it('builds the query of a selection', () => {
    expect(periodQuery({ key: '7d' })).toBe('period=7d');
    expect(periodQuery({ key: 'custom', from: '2026-11-01', to: '2026-11-30' })).toBe(
      'from=2026-11-01&to=2026-11-30',
    );
  });

  it('labels a custom range with its real Riyadh dates (to is exclusive on the server)', () => {
    const view = { from: '2026-10-31T21:00:00.000Z', to: '2026-11-30T21:00:00.000Z' };
    const label = periodLabel('custom', view);
    expect(label).toMatch(/^من 1 .+ إلى 30 /);
  });

  it('knows whether an answer belongs to the current selection', () => {
    const view = { key: 'custom', from: '2026-10-31T21:00:00.000Z' };
    expect(sameSelection(view, { key: 'custom', from: '2026-11-01', to: '2026-11-30' })).toBe(true);
    expect(sameSelection(view, { key: 'custom', from: '2026-11-02', to: '2026-11-30' })).toBe(
      false,
    );
    expect(sameSelection({ key: '30d' }, { key: '30d' })).toBe(true);
    expect(sameSelection({ key: '30d' }, { key: '7d' })).toBe(false);
    expect(riyadhToday(new Date('2026-12-08T21:30:00Z'))).toBe('2026-12-09'); // 00:30 in Riyadh
  });
});
