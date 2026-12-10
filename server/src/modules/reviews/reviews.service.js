import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors.js';
import { REVIEWABLE_STATUS } from './reviews.policy.js';
import * as repo from './reviews.repository.js';

// Same answer as the tracking page for "no such code" and "wrong phone" (no hint which one was wrong).
function ticketNotFound() {
  return new AppError('Ticket not found', { status: 404, code: 'TICKET_NOT_FOUND', expose: true });
}

// `input` is validated (reviews.schemas.js). `onVerified` resets the per-code throttle once code + phone matched.
export async function submitReview(input, onVerified = async () => {}) {
  const ticket = await repo.findTicketForReview(input.publicCode, input.phone);
  if (!ticket) throw ticketNotFound();
  await onVerified();

  if (ticket.status !== REVIEWABLE_STATUS) {
    throw new AppError('Only a completed ticket can be reviewed', {
      status: 409,
      code: 'REVIEW_NOT_ALLOWED',
      expose: true,
    });
  }
  try {
    return await repo.createReview({
      ticketId: ticket.id,
      displayName: input.displayName,
      rating: input.rating,
      body: input.text,
      consentAt: new Date(),
    });
  } catch (err) {
    if (err?.code === 'P2002') {
      throw new ConflictError('This ticket already has a review', 'REVIEW_EXISTS');
    }
    throw err;
  }
}

// What the homepage may show: the name the customer chose, the rating, the words, the service. Nothing else.
export async function publicReviews() {
  const rows = await repo.listApproved();
  return rows.map((r) => ({
    id: r.id,
    name: r.displayName,
    rating: r.rating,
    text: r.body,
    service: r.ticket.serviceNameSnapshot,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function adminReviews(status) {
  const rows = await repo.listForAdmin(status);
  return rows.map((r) => ({
    id: r.id,
    name: r.displayName,
    rating: r.rating,
    text: r.body,
    status: r.status,
    ticketCode: r.ticket.publicCode,
    service: r.ticket.serviceNameSnapshot,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    decidedBy: r.decidedBy?.fullName ?? null,
  }));
}

const ACTIONS = { APPROVED: 'review.approved', HIDDEN: 'review.hidden' };

// Approve or hide. The decision and its audit row are saved together; repeating a decision changes nothing.
export async function decideReview(id, status, actorId) {
  return runInTransaction(async (tx) => {
    const { count } = await repo.decide(id, status, actorId, tx);
    if (count === 0) {
      if (!(await repo.exists(id, tx))) throw new NotFoundError();
      return { changed: false };
    }
    await recordAudit(tx, { actorId, action: ACTIONS[status], targetType: 'review', targetId: id });
    return { changed: true };
  });
}
