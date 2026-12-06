import { describe, expect, it } from 'vitest';
import { canTransition, TICKET_STATUSES } from '../src/modules/tickets/ticket-state.js';
import { STEPS } from '../src/modules/tickets/tickets.repository.js';

const ALLOWED = new Set([
  'UNPAID>PAID_UNASSIGNED',
  'UNPAID>CANCELLED',
  'PAID_UNASSIGNED>ASSIGNED',
  'PAID_UNASSIGNED>TIMED_OUT',
  'ASSIGNED>IN_PROGRESS',
  'ASSIGNED>TIMED_OUT',
  'IN_PROGRESS>COMPLETED',
  'IN_PROGRESS>ASSIGNED',
  'IN_PROGRESS>TIMED_OUT',
  'TIMED_OUT>REFUND_PENDING',
  'REFUND_PENDING>REFUNDED',
  'REFUND_PENDING>REFUND_FAILED',
  'REFUND_FAILED>REFUND_PENDING',
  'REFUND_FAILED>REFUNDED',
]);

describe('ticket state machine', () => {
  const pairs = TICKET_STATUSES.flatMap((from) => TICKET_STATUSES.map((to) => [from, to]));

  it('has the 10 statuses of the Prisma enum, giving 100 pairs', () => {
    expect(TICKET_STATUSES).toHaveLength(10);
    expect(pairs).toHaveLength(100);
  });

  it.each(pairs)('%s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(ALLOWED.has(`${from}>${to}`));
  });

  it('never allows a status to follow itself, or anything to leave a final status', () => {
    for (const s of TICKET_STATUSES) expect(canTransition(s, s)).toBe(false);
    for (const final of ['COMPLETED', 'REFUNDED', 'CANCELLED']) {
      for (const to of TICKET_STATUSES) expect(canTransition(final, to)).toBe(false);
    }
  });

  it('every step of the repository is a legal transition', () => {
    for (const [name, step] of Object.entries(STEPS)) {
      for (const from of step.from) {
        expect(canTransition(from, step.to), `${name}: ${from} -> ${step.to}`).toBe(true);
      }
    }
  });

  it('a step may also KEEP a status (not a transition), and only the reassignment does', () => {
    const keepers = Object.entries(STEPS).filter(([, step]) => step.keeps);
    expect(keepers.map(([name]) => name)).toEqual(['reassign']);
    for (const [, step] of keepers) expect(step.keeps).toEqual([step.to]);
  });
});
