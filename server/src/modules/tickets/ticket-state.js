import { ConflictError } from '../../shared/errors.js';

// ADR-005 / ADR-029: the ONLY definition of which ticket status may follow which. Pure: no database.
export const TICKET_STATUSES = Object.freeze([
  'UNPAID',
  'PAID_UNASSIGNED',
  'ASSIGNED',
  'IN_PROGRESS',
  'COMPLETED',
  'TIMED_OUT',
  'REFUND_PENDING',
  'REFUNDED',
  'REFUND_FAILED',
  'CANCELLED',
]);

export const TRANSITIONS = Object.freeze({
  UNPAID: ['PAID_UNASSIGNED', 'CANCELLED'],
  PAID_UNASSIGNED: ['ASSIGNED', 'TIMED_OUT'],
  ASSIGNED: ['IN_PROGRESS', 'TIMED_OUT'],
  IN_PROGRESS: ['COMPLETED', 'ASSIGNED', 'TIMED_OUT'], // ASSIGNED: an admin reassigns it (T4.8)
  COMPLETED: [],
  TIMED_OUT: ['REFUND_PENDING'],
  REFUND_PENDING: ['REFUNDED', 'REFUND_FAILED'],
  REFUND_FAILED: ['REFUND_PENDING', 'REFUNDED'], // retried, or an admin refunded it by hand
  REFUNDED: [],
  CANCELLED: [],
});

export const canTransition = (from, to) => TRANSITIONS[from]?.includes(to) ?? false;

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new ConflictError(`Illegal ticket transition ${from} -> ${to}`, 'ILLEGAL_TRANSITION');
  }
}
