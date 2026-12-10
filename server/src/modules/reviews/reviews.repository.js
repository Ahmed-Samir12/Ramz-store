import { prisma } from '../../database/prisma.js';
import { ADMIN_LIST_SIZE, PUBLIC_LIST_SIZE } from './reviews.policy.js';

// ONE query: the code AND the phone must both match (as on the tracking page), so a wrong phone and an unknown code
// look the same. Only what the review needs is read: no customer name, email or answers.
export function findTicketForReview(publicCode, customerPhone, db = prisma) {
  return db.ticket.findFirst({
    where: { publicCode, customerPhone, anonymizedAt: null },
    select: { id: true, status: true },
  });
}

export function createReview(data, db = prisma) {
  return db.review.create({ data, select: { id: true, status: true } });
}

// The homepage: approved only, newest decision first. The service name is the snapshot taken at booking.
export function listApproved(db = prisma) {
  return db.review.findMany({
    where: { status: 'APPROVED' },
    orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }],
    take: PUBLIC_LIST_SIZE,
    select: {
      id: true,
      displayName: true,
      rating: true,
      body: true,
      createdAt: true,
      ticket: { select: { serviceNameSnapshot: true } },
    },
  });
}

// The admin queue: pending oldest first (fair order), the others newest first.
export function listForAdmin(status, db = prisma) {
  return db.review.findMany({
    where: { status },
    orderBy: status === 'PENDING' ? { createdAt: 'asc' } : { decidedAt: 'desc' },
    take: ADMIN_LIST_SIZE,
    select: {
      id: true,
      displayName: true,
      rating: true,
      body: true,
      status: true,
      createdAt: true,
      decidedAt: true,
      ticket: { select: { publicCode: true, serviceNameSnapshot: true } },
      decidedBy: { select: { fullName: true } },
    },
  });
}

// Conditional update: only a review that is not already in that state changes, so two admins clicking at once
// produce one decision and one audit row.
export function decide(id, status, actorId, db = prisma) {
  return db.review.updateMany({
    where: { id, status: { not: status } },
    data: { status, decidedAt: new Date(), decidedById: actorId },
  });
}

export function exists(id, db = prisma) {
  return db.review.findUnique({ where: { id }, select: { id: true } });
}
