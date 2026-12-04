import { describe, expect, it } from 'vitest';
import { computeStatus } from '../src/modules/availability/availability.status.js';

const base = { online: true, pref: 'AVAILABLE', openCount: 0, capacity: 3 };

describe('computeStatus (the table of availability-and-assignment.md)', () => {
  it.each([
    ['idle: online, nothing open', {}, 'idle'],
    ['busy: online, some open', { openCount: 1 }, 'busy'],
    ['busy: one below capacity', { openCount: 2 }, 'busy'],
    ['at capacity: open equals capacity', { openCount: 3 }, 'at_capacity'],
    ['at capacity: capacity was lowered below the open count', { openCount: 5 }, 'at_capacity'],
    ['away: online but on a break', { pref: 'AWAY' }, 'away'],
    ['away keeps its status even with open tickets', { pref: 'AWAY', openCount: 2 }, 'away'],
    ['offline: no heartbeat', { online: false }, 'offline'],
    ['offline beats away', { online: false, pref: 'AWAY' }, 'offline'],
    ['offline beats at capacity', { online: false, openCount: 3 }, 'offline'],
  ])('%s', (_name, over, expected) => {
    expect(computeStatus({ ...base, ...over })).toBe(expected);
  });
});
