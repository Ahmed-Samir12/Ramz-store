// How a presence status is shown (Arabic). The status itself is decided by the server only
// (server/src/modules/availability/availability.status.js): the client never recomputes it.
export const PRESENCE_STATUS = {
  idle: { label: 'متاح', tone: 'ok' },
  busy: { label: 'مشغول', tone: 'info' },
  at_capacity: { label: 'اكتملت السعة', tone: 'warn' },
  away: { label: 'في استراحة', tone: 'muted' },
  offline: { label: 'غير متصل', tone: 'muted' },
};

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
