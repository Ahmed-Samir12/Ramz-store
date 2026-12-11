import { describe, expect, it } from 'vitest';
import {
  ALL_CLOSED,
  branchHoursLines,
  branchHoursText,
  formatTime,
  legacyHoursText,
  summarizeWeeklyHours,
  weeklyHoursSchema,
} from '../src/shared/branch-hours.js';
import { branches as seedBranches } from '../prisma/seed-data.js';
import { WEEK_9_TO_5 } from './helpers/hours.js';

const day = (...pairs) => pairs.map(([open, close]) => ({ open, close }));
const week = (over = {}) => ({ ...ALL_CLOSED, ...over });
const issues = (value) =>
  weeklyHoursSchema.safeParse(value).error?.issues.map((i) => i.message) ?? [];

describe('weeklyHoursSchema (ADR-061)', () => {
  it('accepts a closed week, one period, two periods and a period ending at midnight', () => {
    expect(issues(ALL_CLOSED)).toEqual([]);
    expect(issues(WEEK_9_TO_5)).toEqual([]);
    expect(issues(week({ thu: day(['08:00', '12:00'], ['16:00', '24:00']) }))).toEqual([]);
    expect(issues(week({ fri: day(['00:00', '01:30']) }))).toEqual([]);
  });

  it('rejects a closing time that is not after the opening time (no wrap past midnight)', () => {
    expect(issues(week({ sat: day(['17:00', '09:00']) }))).toContain('close_before_open');
    expect(issues(week({ sat: day(['09:00', '09:00']) }))).toContain('close_before_open');
    expect(issues(week({ sat: day(['22:00', '00:00']) }))).toContain('close_before_open');
  });

  it('rejects overlapping, touching or unsorted periods, and more than two a day', () => {
    expect(issues(week({ sat: day(['08:00', '12:00'], ['11:00', '14:00']) }))).toContain(
      'periods_overlap',
    );
    expect(issues(week({ sat: day(['08:00', '12:00'], ['12:00', '14:00']) }))).toContain(
      'periods_overlap',
    );
    expect(issues(week({ sat: day(['16:00', '20:00'], ['08:00', '12:00']) }))).toContain(
      'periods_overlap',
    );
    const three = day(['01:00', '02:00'], ['03:00', '04:00'], ['05:00', '06:00']);
    expect(weeklyHoursSchema.safeParse(week({ sat: three })).success).toBe(false);
  });

  it('rejects malformed times: 24:00 as an opening, 9:00, 25:00, 12:60, Arabic digits', () => {
    for (const [open, close] of [
      ['24:00', '24:00'],
      ['9:00', '17:00'],
      ['09:00', '25:00'],
      ['09:00', '12:60'],
      ['٠٩:٠٠', '17:00'],
    ]) {
      expect(weeklyHoursSchema.safeParse(week({ sat: day([open, close]) })).success).toBe(false);
    }
  });

  it('needs all seven days and nothing else, and no extra keys in a period', () => {
    const { fri: _fri, ...sixDays } = ALL_CLOSED;
    expect(weeklyHoursSchema.safeParse(sixDays).success).toBe(false);
    expect(weeklyHoursSchema.safeParse({ ...ALL_CLOSED, holiday: [] }).success).toBe(false);
    const extra = week({ sat: [{ open: '09:00', close: '10:00', note: 'x' }] });
    expect(weeklyHoursSchema.safeParse(extra).success).toBe(false);
  });
});

describe('display (Arabic 12-hour, Latin digits, no timezone label)', () => {
  it('formats times in 12-hour form', () => {
    expect(formatTime('00:00')).toBe('12:00 ص');
    expect(formatTime('08:05')).toBe('8:05 ص');
    expect(formatTime('12:00')).toBe('12:00 م');
    expect(formatTime('16:30')).toBe('4:30 م');
    expect(formatTime('23:59')).toBe('11:59 م');
    expect(formatTime('24:00')).toBe('12:00 ص');
    expect(formatTime('16:30', 'en')).toBe('4:30 PM');
  });

  it('groups consecutive days with the same hours', () => {
    expect(summarizeWeeklyHours(WEEK_9_TO_5)).toEqual([
      { days: 'السبت – الخميس', times: '9:00 ص – 5:00 م' },
      { days: 'الجمعة', times: 'مغلق' },
    ]);
    const split = week({
      sat: day(['09:00', '17:00']),
      sun: day(['09:00', '17:00']),
      mon: day(['08:00', '12:00'], ['16:00', '24:00']),
    });
    expect(summarizeWeeklyHours(split)).toEqual([
      { days: 'السبت – الأحد', times: '9:00 ص – 5:00 م' },
      { days: 'الاثنين', times: '8:00 ص – 12:00 م، 4:00 م – 12:00 ص' },
      { days: 'الثلاثاء – الجمعة', times: 'مغلق' },
    ]);
  });

  it('says "daily" when the whole week is the same', () => {
    expect(summarizeWeeklyHours(seedBranches[0].weeklyHours)).toEqual([
      { days: 'يوميًا', times: '8:00 ص – 12:00 م، 4:00 م – 11:30 م' },
    ]);
    expect(branchHoursText(seedBranches[0], 'en')).toBe(
      'Daily: 8:00 AM – 12:00 PM, 4:00 PM – 11:30 PM',
    );
  });

  it('shows nothing rather than wrong hours for a value that breaks the rules', () => {
    expect(summarizeWeeklyHours({ sat: 'x' })).toEqual([]);
  });

  it('shows legacy text cleaned and without the timezone label', () => {
    expect(legacyHoursText('08:00–12:00 (Asia/Riyadh)')).toBe('08:00–12:00');
    expect(legacyHoursText('السبت‮ 9 ص')).toBe('السبت 9 ص');
    expect(
      branchHoursLines({ weeklyHours: null, legacyWorkingHours: 'من 9 (asia/riyadh)' }),
    ).toEqual([{ days: '', times: 'من 9' }]);
    expect(branchHoursText({ weeklyHours: null, legacyWorkingHours: 'من 9' })).toBe('من 9');
  });
});

describe('seed branches', () => {
  it('have valid weekly hours', () => {
    for (const branch of seedBranches) {
      expect(weeklyHoursSchema.safeParse(branch.weeklyHours).success, branch.slug).toBe(true);
    }
  });
});
