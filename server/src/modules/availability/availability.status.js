// The one place that decides what an employee's status is (ADR-009, ADR-032). Pure: no database.
// `online` is computed in SQL with the database clock (same ONLINE_WINDOW_SECONDS as assignment), never here.
export const PRESENCE_STATUSES = Object.freeze(['idle', 'busy', 'at_capacity', 'away', 'offline']);

// Order matters. Offline beats away: with no heartbeat the "away" preference means nothing, and the person cannot
// be reached either way. Capacity may be lowered below the open count (ADR-022), hence >=.
export function computeStatus({ online, pref, openCount, capacity }) {
  if (!online) return 'offline';
  if (pref === 'AWAY') return 'away';
  if (openCount >= capacity) return 'at_capacity';
  if (openCount === 0) return 'idle';
  return 'busy';
}
