// Display helpers for the M7 dashboards (ADR-045). Numbers are computed by the SERVER; this file only formats them.
// Latin digits and the Gregorian calendar, like formatSar and formatDateTime (lib/format.js).

const LOCALE = 'ar-SA-u-nu-latn-ca-gregory';
export const REPORT_TIMEZONE = 'Asia/Riyadh';

const countFormat = new Intl.NumberFormat('ar-SA-u-nu-latn');
const percentFormat = new Intl.NumberFormat('ar-SA-u-nu-latn', {
  style: 'percent',
  maximumFractionDigits: 0,
});

export const formatCount = (value) => countFormat.format(value ?? 0);

// A fraction 0..1 as a whole percentage, or "—" when there is nothing to measure (never a fake 0%).
export const formatPercent = (fraction) =>
  fraction === null || fraction === undefined ? '—' : percentFormat.format(fraction);

// Seconds as "45 د", "2 س 10 د" or "1 ي 3 س". null (no finished ticket) is "—".
export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${formatCount(minutes)} د`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${formatCount(hours)} س ${formatCount(rest)} د` : `${formatCount(hours)} س`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours
    ? `${formatCount(days)} ي ${formatCount(restHours)} س`
    : `${formatCount(days)} ي`;
}

// A bucket start ('YYYY-MM-DD', already a Riyadh calendar date from the server). Read as a plain date (UTC) so the
// browser's own timezone can never move it by a day.
const dayLabel = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const monthLabel = new Intl.DateTimeFormat(LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function bucketLabel(start, granularity = 'day') {
  const date = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return start;
  if (granularity === 'month') return monthLabel.format(date);
  if (granularity === 'week') return `أسبوع ${dayLabel.format(date)}`;
  return dayLabel.format(date);
}

// "Today" in Riyadh, for the dashboard headers.
const todayFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: 'full',
  timeZone: REPORT_TIMEZONE,
});
export const formatToday = (date = new Date()) => todayFormat.format(date);

const timeFormat = new Intl.DateTimeFormat(LOCALE, {
  timeStyle: 'short',
  timeZone: REPORT_TIMEZONE,
});
export const formatTime = (date) => (date ? timeFormat.format(date) : '');

// The period chosen in the UI, as the server labels it.
export const PERIODS = [
  { key: '7d', label: '7 أيام' },
  { key: '30d', label: '30 يوماً' },
  { key: '90d', label: '90 يوماً' },
];
export const periodLabel = (key) => {
  const found = PERIODS.find((p) => p.key === key);
  return found ? `آخر ${found.label}` : 'فترة مخصصة';
};

export const GRANULARITIES = [
  { key: 'day', label: 'يومي' },
  { key: 'week', label: 'أسبوعي' },
  { key: 'month', label: 'شهري' },
];

// Change against the previous period of the same length, as a fraction. Only when it can be computed honestly:
// no previous value (0 or missing) means no comparison at all, never "+100%".
export function periodDelta(current, previous) {
  if (current === null || current === undefined) return null;
  if (previous === null || previous === undefined || previous === 0) return null;
  return (current - previous) / previous;
}

// Status names for the ADMIN charts (staff wording, not the customer wording of lib/ticketStatus.js).
export const STATUS_LABEL = {
  UNPAID: 'بانتظار الدفع',
  PAID_UNASSIGNED: 'بانتظار الإسناد',
  ASSIGNED: 'مُسند',
  IN_PROGRESS: 'قيد التنفيذ',
  COMPLETED: 'مكتمل',
  TIMED_OUT: 'انتهت المهلة',
  REFUND_PENDING: 'استرداد قيد المعالجة',
  REFUNDED: 'مسترد',
  REFUND_FAILED: 'تعذّر الاسترداد',
  CANCELLED: 'ملغي',
};
export const statusLabel = (status) => STATUS_LABEL[status] ?? status;

// Short riyal amounts for chart axes ("1.2 ألف"). Exact amounts (tables, tooltips, cards) use formatSar.
const compactFormat = new Intl.NumberFormat('ar-SA-u-nu-latn', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
export const formatRiyalsCompact = (halalas) => compactFormat.format((halalas ?? 0) / 100);

// The colour (a design-token name, see components/charts/charts.jsx and the .dot--* classes) of each status in the
// admin charts. Few colours on purpose: finished well, waiting, being worked on, went wrong, neutral.
export const STATUS_TONE = {
  UNPAID: 'muted',
  PAID_UNASSIGNED: 'warning',
  ASSIGNED: 'indigo',
  IN_PROGRESS: 'blue',
  COMPLETED: 'success',
  TIMED_OUT: 'danger',
  REFUND_PENDING: 'warning',
  REFUNDED: 'navy',
  REFUND_FAILED: 'danger',
  CANCELLED: 'muted',
};
