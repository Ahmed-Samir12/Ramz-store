// A number of minutes as short Arabic text for the notification report (T5.3). null means "no data in the window".
export function formatMinutes(minutes) {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} دقيقة`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours < 24) return rest === 0 ? `${hours} ساعة` : `${hours} ساعة و${rest} دقيقة`;
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days} يوم` : `${days} يوم و${restHours} ساعة`;
}

// T5.6 (ADR-041): why we stopped emailing an address, in words an admin understands.
const EMAIL_REASONS = { BOUNCED: 'البريد مرتجع', COMPLAINED: 'شكوى رسائل مزعجة' };
export const emailReason = (reason) => EMAIL_REASONS[reason] ?? 'مشكلة في البريد';
