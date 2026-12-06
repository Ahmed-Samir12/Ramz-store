// The countdown to a ticket's deadline. Pure: the component feeds it milliseconds.

const pad = (n) => String(n).padStart(2, '0');

// 3_725_000 -> "01:02:05". Latin digits, hours may pass 24 only by mistake (the deadline is 24 h after payment).
export function formatRemaining(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

// How urgent it looks. Colour is never the only signal: the page also prints the time.
export function countdownTone(ms) {
  if (!Number.isFinite(ms)) return 'ok';
  if (ms <= 0) return 'expired';
  if (ms < 60 * 60 * 1000) return 'danger';
  if (ms < 3 * 60 * 60 * 1000) return 'warn';
  return 'ok';
}
