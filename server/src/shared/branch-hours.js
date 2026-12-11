import { z } from 'zod';
import { cleanText } from './text.js';

// A branch's weekly opening hours (ADR-061). Stored as JSONB in branches.weekly_hours, always in Riyadh local time
// (the office's wall clock; Saudi Arabia has no daylight saving, so a stored "16:00" never shifts).
//
//   { sat: [{ open: '08:00', close: '12:00' }, { open: '16:00', close: '23:30' }], ..., fri: [] }
//
// - Every weekday key is present, in the Saudi week order below. An empty array means closed that day.
// - At most MAX_PERIODS periods a day (a morning and an evening shift), sorted, with a gap between them.
// - "HH:MM", 24-hour, Latin digits. `close` is strictly after `open` on the SAME day. "24:00" is allowed only as a
//   closing time and means midnight at the end of the day. Hours past midnight belong to the next day's first period
//   (a branch open 16:00 to 01:00 on Thursday is Thursday 16:00-24:00 and Friday 00:00-01:00).
// This module is the source of truth: the admin form only helps, the server validates.

export const WEEKDAYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
export const MAX_PERIODS = 2;

const DAY_NAMES = {
  ar: {
    sat: 'السبت',
    sun: 'الأحد',
    mon: 'الاثنين',
    tue: 'الثلاثاء',
    wed: 'الأربعاء',
    thu: 'الخميس',
    fri: 'الجمعة',
  },
  en: { sat: 'Sat', sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri' },
};

const WORDS = {
  ar: { am: 'ص', pm: 'م', closed: 'مغلق', daily: 'يوميًا', join: '، ' },
  en: { am: 'AM', pm: 'PM', closed: 'Closed', daily: 'Daily', join: ', ' },
};

// "HH:MM" to minutes after midnight. Only well-formed values reach here (the schema checks first).
export function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

const openTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { message: 'invalid_time' });
const closeTime = z
  .string()
  .regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/, { message: 'invalid_time' });

const period = z
  .object({ open: openTime, close: closeTime })
  .strict()
  .refine((p) => toMinutes(p.close) > toMinutes(p.open), {
    message: 'close_before_open',
    path: ['close'],
  });

const dayPeriods = z
  .array(period)
  .max(MAX_PERIODS)
  .superRefine((periods, ctx) => {
    for (let i = 1; i < periods.length; i += 1) {
      // Strictly after: two periods that touch are one period, and must be entered as one.
      if (toMinutes(periods[i].open) <= toMinutes(periods[i - 1].close)) {
        ctx.addIssue({ code: 'custom', message: 'periods_overlap', path: [i, 'open'] });
      }
    }
  });

export const weeklyHoursSchema = z
  .object(Object.fromEntries(WEEKDAYS.map((day) => [day, dayPeriods])))
  .strict();

export const ALL_CLOSED = Object.freeze(Object.fromEntries(WEEKDAYS.map((day) => [day, []])));

// "16:30" -> "4:30 م" (Arabic) or "4:30 PM". Midnight, as "00:00" or as the closing "24:00", is "12:00 ص".
// Latin digits, like the prices and dates on the rest of the site (client/src/lib/format.js).
export function formatTime(time, lang = 'ar') {
  const words = WORDS[lang] ?? WORDS.ar;
  const total = toMinutes(time) % (24 * 60);
  const hours24 = Math.floor(total / 60);
  const minutes = String(total % 60).padStart(2, '0');
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${minutes} ${hours24 < 12 ? words.am : words.pm}`;
}

function periodsText(periods, lang) {
  const words = WORDS[lang] ?? WORDS.ar;
  if (periods.length === 0) return words.closed;
  return periods
    .map((p) => `${formatTime(p.open, lang)} – ${formatTime(p.close, lang)}`)
    .join(words.join);
}

// The week as short lines for people: consecutive days with the same hours are grouped.
//   [{ days: 'السبت – الخميس', times: '8:00 ص – 12:00 م، 4:00 م – 11:30 م' }, { days: 'الجمعة', times: 'مغلق' }]
// A value that does not pass the schema (should never happen: the database has a CHECK and every write is validated)
// gives an empty list rather than wrong hours.
export function summarizeWeeklyHours(value, lang = 'ar') {
  const parsed = weeklyHoursSchema.safeParse(value);
  if (!parsed.success) return [];
  const hours = parsed.data;
  const names = DAY_NAMES[lang] ?? DAY_NAMES.ar;
  const words = WORDS[lang] ?? WORDS.ar;

  const groups = [];
  for (const day of WEEKDAYS) {
    const times = periodsText(hours[day], lang);
    const last = groups.at(-1);
    if (last && last.times === times) last.to = day;
    else groups.push({ from: day, to: day, times });
  }
  if (groups.length === 1) return [{ days: words.daily, times: groups[0].times }];
  return groups.map((g) => ({
    days: g.from === g.to ? names[g.from] : `${names[g.from]} – ${names[g.to]}`,
    times: g.times,
  }));
}

// The text copy written to branches.working_hours for the previous release (ADR-050 expand/contract): Arabic, one
// line, a few hundred characters at most.
export function weeklyHoursText(value) {
  return branchHoursText({ weeklyHours: value }, 'ar');
}

// Free text of a row the ADR-061 migration could not convert (weeklyHours still null), cleaned for display: control and bidi
// characters removed, and the "(Asia/Riyadh)" label dropped (customers only ever see Riyadh time).
export function legacyHoursText(text) {
  return cleanText(String(text ?? '').replace(/\(\s*Asia\/Riyadh\s*\)/giu, ''));
}

// The hours of a branch row ({ weeklyHours, legacyWorkingHours }) as display lines. A legacy row gives one line with
// no day label. This is what the public API sends; clients only render it.
export function branchHoursLines(branch, lang = 'ar') {
  if (branch.weeklyHours) return summarizeWeeklyHours(branch.weeklyHours, lang);
  const legacy = legacyHoursText(branch.legacyWorkingHours);
  return legacy ? [{ days: '', times: legacy }] : [];
}

// One line, for the chat assistant: "السبت – الخميس: 8:00 ص – 12:00 م؛ الجمعة: مغلق".
export function branchHoursText(branch, lang = 'ar') {
  const separator = lang === 'en' ? '; ' : '؛ ';
  return branchHoursLines(branch, lang)
    .map((line) => (line.days ? `${line.days}: ${line.times}` : line.times))
    .join(separator);
}
