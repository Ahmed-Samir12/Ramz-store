import { logger } from '../../shared/logger.js';
import * as bookingService from './booking.service.js';
import { generateTicketCode } from './ticket-code.js';

// GET /api/v1/services/:slug/booking-options
export async function options(req, res) {
  const result = await bookingService.getBookingOptions(req.validated.params.slug);

  res.json(result);
}

// POST /api/v1/bookings
export async function create(req, res) {
  const input = req.validated.body;

  // Honeypot: behave like a successful booking without creating a ticket.
  // Never log the submitted honeypot value or customer information.
  if (input.website.trim() !== '') {
    logger.warn({ requestId: res.locals.requestId }, 'booking honeypot triggered');

    return res.status(201).json({
      publicCode: generateTicketCode(),
    });
  }

  const result = await bookingService.createBooking(input);

  return res.status(201).json(result);
}
