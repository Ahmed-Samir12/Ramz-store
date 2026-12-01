import { AppError } from '../../shared/errors.js';
import { UNPAID_TTL_MINUTES } from '../booking/booking.policy.js';
import * as repo from './tracking.repository.js';

// One answer for "no such code" AND "wrong phone": same status, same code, same message.
function notFound() {
  return new AppError('Ticket not found', { status: 404, code: 'TICKET_NOT_FOUND', expose: true });
}

const iso = (date) => (date ? new Date(date).toISOString() : null);

// The customer-facing view. Every field is listed by hand, so a column added to the table later is never sent by
// accident. `expiresAt` exists only while the ticket is unpaid: it is when the expiry job cancels it (T2.6).
function view(row) {
  return {
    publicCode: row.publicCode,
    status: row.status,
    serviceName: row.serviceNameSnapshot,
    branchName: row.branch.nameAr,
    createdAt: iso(row.createdAt),
    expiresAt:
      row.status === 'UNPAID'
        ? iso(new Date(row.createdAt).getTime() + UNPAID_TTL_MINUTES * 60 * 1000)
        : null,
    paidAt: iso(row.paidAt),
    dueAt: iso(row.dueAt),
    completedAt: iso(row.completedAt),
    timedOutAt: iso(row.timedOutAt),
  };
}

// `publicCode` and `phone` are already validated and normalized (tracking.schemas.js).
export async function trackTicket({ publicCode, phone }) {
  const row = await repo.findTicketByCodeAndPhone(publicCode, phone);

  if (!row) throw notFound();

  return view(row);
}
