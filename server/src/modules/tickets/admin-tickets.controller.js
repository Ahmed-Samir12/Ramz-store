// HTTP only. Every route runs behind requireStaff, requirePasswordChanged and requireAdmin (see the routes file).
// The actor is ALWAYS req.staff.id, never something from the request.
import * as service from './admin-tickets.service.js';
import * as notification from './notification.service.js';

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

// POST /api/v1/admin/tickets/:ticketId/notified   (T5.2, ADR-039; no body)
export async function notified(req, res) {
  res.json(
    await notification.markNotified({
      ticketId: req.validated.params.ticketId,
      actor: { type: 'ADMIN', id: req.staff.id },
    }),
  );
}

// GET /api/v1/admin/tickets/:ticketId/contact   (T5.2, product decision 2; audited)
export async function contact(req, res) {
  res.json(await notification.contactForAdmin(req.staff.id, req.validated.params.ticketId));
}

// GET /api/v1/admin/reports/notifications?days=30 | ?from=YYYY-MM-DD&to=YYYY-MM-DD   (T5.3, ADR-062)
export async function notificationReport(req, res) {
  res.json(await notification.notificationReport(req.validated.query));
}
