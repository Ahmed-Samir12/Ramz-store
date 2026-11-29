import { ValidationError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import * as bookingService from './booking.service.js';

const PUBLIC_CACHE = 'public, max-age=60';
const SESSION_CODES = 5;

// GET /api/v1/services/:slug/booking-options
// Public and the same for every visitor, so it may be cached briefly. POST validates against the CURRENT form
// anyway, so a cached copy can only cause a clear 400.
export async function options(req, res) {
  const result = await bookingService.getBookingOptions(req.validated.params.slug);

  res.set('Cache-Control', PUBLIC_CACHE).json(result);
}

// POST /api/v1/bookings
// 201 for a new ticket, 200 when the same Idempotency-Key was already used (a retry).
export async function create(req, res) {
  const input = req.validated.body;

  // Honeypot: a person never fills this hidden field. The request is refused with a generic 400 and nothing is
  // saved. It is NOT answered with a fake success: a real customer whose browser autofilled the field must never
  // be told "booked" for a ticket that does not exist. Never log the submitted value or customer information.
  if (input.website.trim() !== '') {
    logger.warn({ requestId: res.locals.requestId }, 'booking honeypot triggered');

    throw new ValidationError([
      { location: 'body', path: 'website', code: 'custom', message: 'request_rejected' },
    ]);
  }

  const { ticket, created } = await bookingService.createBooking(input, req.idempotencyKey);

  // The payment pages (T3.2) only serve codes that belong to this browser's session. Keep the last five.
  const earlier = Array.isArray(req.session.bookings) ? req.session.bookings : [];
  req.session.bookings = [
    ticket.publicCode,
    ...earlier.filter((code) => code !== ticket.publicCode),
  ].slice(0, SESSION_CODES);

  return res.status(created ? 201 : 200).json(ticket);
}
