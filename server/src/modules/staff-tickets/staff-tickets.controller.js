// HTTP only. The employee is ALWAYS req.staff.id (from the session and the database), never from the request.
// Every route runs behind requireStaff, requirePasswordChanged and requireEmployee (see the routes file).
import * as service from './staff-tickets.service.js';

// GET /api/v1/staff/tickets
export async function list(req, res) {
  res.json(await service.listMyTickets(req.staff.id));
}

// GET /api/v1/staff/tickets/:code
export async function get(req, res) {
  res.json(await service.getMyTicket(req.staff.id, req.validated.params.code));
}

// POST /api/v1/staff/tickets/:code/start
export async function start(req, res) {
  res.json(await service.startTicket(req.staff.id, req.validated.params.code));
}

// POST /api/v1/staff/tickets/:code/complete
export async function complete(req, res) {
  res.json(await service.completeTicket(req.staff.id, req.validated.params.code));
}

// POST /api/v1/staff/tickets/:code/notified   (no body: the actor and the time come from the server)
export async function notified(req, res) {
  res.json(await service.markMyTicketNotified(req.staff.id, req.validated.params.code));
}
