// HTTP only. Every route runs behind requireStaff, requirePasswordChanged and requireAdmin (see the routes file).
// The actor is ALWAYS req.staff.id, never something from the request.
import * as service from './refunds.admin.service.js';

// GET /api/v1/admin/refunds
export async function queue(req, res) {
  res.json(await service.getQueue());
}

// POST /api/v1/admin/refunds/:refundId/retry
export async function retry(req, res) {
  res.json(await service.retryRefund(req.staff.id, req.validated.params.refundId));
}

// POST /api/v1/admin/tickets/:ticketId/queue-refund
export async function queueRefund(req, res) {
  res.json(await service.queueRefund(req.staff.id, req.validated.params.ticketId));
}

// POST /api/v1/admin/refunds/:refundId/close  (ADR-059)
export async function close(req, res) {
  res.json(
    await service.closeRefund(req.staff.id, req.validated.params.refundId, req.validated.body.note),
  );
}
