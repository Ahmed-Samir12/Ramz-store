import { ValidationError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import * as service from './reviews.service.js';

// POST /api/v1/reviews  { publicCode, phone, displayName, rating, text, consent: true }
// 201 { review: { status: 'PENDING' } }: it appears on the homepage only after an admin approves it.
export async function submit(req, res) {
  const input = req.validated.body;
  // Honeypot, same rule as the booking form: a generic 400, never a fake success, nothing logged about the customer.
  if (input.website.trim() !== '') {
    logger.warn({ requestId: res.locals.requestId }, 'review honeypot triggered');
    throw new ValidationError([
      { location: 'body', path: 'website', code: 'custom', message: 'request_rejected' },
    ]);
  }
  const review = await service.submitReview(input, () => req.trackAttempt.succeeded());
  res.status(201).json({ review: { status: review.status } });
}

// GET /api/v1/reviews
export async function list(req, res) {
  res.json({ reviews: await service.publicReviews() });
}

// GET /api/v1/admin/reviews?status=PENDING
export async function adminList(req, res) {
  res.json({ reviews: await service.adminReviews(req.validated.query.status) });
}

export async function approve(req, res) {
  res.json(await service.decideReview(req.validated.params.reviewId, 'APPROVED', req.staff.id));
}

export async function hide(req, res) {
  res.json(await service.decideReview(req.validated.params.reviewId, 'HIDDEN', req.staff.id));
}
