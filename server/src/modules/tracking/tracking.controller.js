import * as trackingService from './tracking.service.js';

// POST /api/v1/track  { publicCode, phone }
// POST on purpose: a code and a phone number in a URL would end up in browser history and server logs.
export async function track(req, res) {
  const ticket = await trackingService.trackTicket(req.validated.body); // throws 404 TICKET_NOT_FOUND

  await req.trackAttempt.succeeded();

  res.json({ ticket });
}
