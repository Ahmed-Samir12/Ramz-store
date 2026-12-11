// How a presence status is shown (Arabic). The status itself is decided by the server only
// (server/src/modules/availability/availability.status.js): the client never recomputes it.
export const PRESENCE_STATUS = {
  idle: { label: 'متاح', tone: 'ok' },
  busy: { label: 'مشغول', tone: 'info' },
  at_capacity: { label: 'اكتملت السعة', tone: 'warn' },
  away: { label: 'في استراحة', tone: 'muted' },
  offline: { label: 'غير متصل', tone: 'muted' },
};

// The admin attendance board (ADR-062) in server status order. `label` there distinguishes "away" (logged in, on a
// break: غير متاح) from "offline" (no heartbeat: غير متصل); `accent` names a kpi/pill tone; `icon` is an Icon name.
// Staff pages keep PRESENCE_STATUS wording ("في استراحة" is what the employee chose).
export const BOARD_STATUSES = [
  { status: 'idle', label: 'متاح', hint: 'جاهز لاستلام طلب', accent: 'success', icon: 'check' },
  {
    status: 'busy',
    label: 'مشغول',
    hint: 'لديه طلبات ويستلم المزيد',
    accent: 'info',
    icon: 'briefcase',
  },
  {
    status: 'at_capacity',
    label: 'مكتمل السعة',
    hint: 'لا يستلم طلبات جديدة',
    accent: 'warning',
    icon: 'layers',
  },
  {
    status: 'away',
    label: 'غير متاح',
    hint: 'متصل لكنه في استراحة',
    accent: 'neutral',
    icon: 'clock',
  },
  {
    status: 'offline',
    label: 'غير متصل',
    hint: 'لا اتصال بالنظام',
    accent: 'danger',
    icon: 'close',
  },
];

export const boardStatus = (status) =>
  BOARD_STATUSES.find((entry) => entry.status === status) ?? {
    status,
    label: 'غير معروف',
    accent: 'neutral',
    icon: 'alert',
  };

// Open tickets against capacity, 0..100, for a workload bar. Capacity can be lowered below the open count (ADR-022):
// the bar is then full, the text still says the real numbers.
export function loadPercent(open, capacity) {
  if (!capacity || capacity <= 0) return open > 0 ? 100 : 0;
  return Math.min(100, Math.round((open / capacity) * 100));
}

export const presenceInfo = (status) =>
  PRESENCE_STATUS[status] ?? { label: 'غير معروف', tone: 'muted' };

// "Last seen" from the seconds the SERVER computed (a wrong clock on this computer cannot matter).
export function formatAgo(seconds) {
  if (seconds === null || seconds === undefined) return 'لم يتصل بعد';
  if (seconds < 60) return 'الآن';
  if (seconds < 3600) return `منذ ${Math.floor(seconds / 60)} د`;
  if (seconds < 86_400) return `منذ ${Math.floor(seconds / 3600)} س`;
  return `منذ ${Math.floor(seconds / 86_400)} يوم`;
}
