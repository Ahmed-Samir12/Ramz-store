// HTTP only. Every route runs behind requireStaff, requirePasswordChanged and requireAdmin (see the routes file).
// The actor is ALWAYS req.staff.id, never something from the request.
import * as service from './admin-tickets.service.js';

// GET /api/v1/admin/tickets
export async function list(req, res) {
  res.json(await service.listOpenTickets());
}

// POST /api/v1/admin/tickets/:ticketId/reassign   body: { employeeId, fromEmployeeId, reasonCode, note? }
export async function reassign(req, res) {
  res.json(
    await service.reassignTicket(req.staff.id, req.validated.params.ticketId, req.validated.body),
  );
}
