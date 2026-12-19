// HTTP only: read the validated request, call the service, send the answer (ADR-066).
import { ValidationError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import * as service from './service-requests.service.js';

// POST /api/v1/service-requests  (Idempotency-Key header)
// 201 { reference } for a new request, 200 with the same reference when the same form is sent again (a retry).
export async function submit(req, res) {
  const input = req.validated.body;
  // Honeypot, the same rule as the booking and review forms: a generic 400, never a fake success, and nothing about
  // the customer in the log line.
  if (input.website.trim() !== '') {
    logger.warn({ requestId: res.locals.requestId }, 'service request honeypot triggered');
    throw new ValidationError([
      { location: 'body', path: 'website', code: 'custom', message: 'request_rejected' },
    ]);
  }
  const { reference, created } = await service.submitRequest(input, req.idempotencyKey);
  res.status(created ? 201 : 200).json({ request: { reference } });
}

// GET /api/v1/admin/service-requests?status=&categoryId=
export async function adminList(req, res) {
  res.json(await service.listRequests(req.validated.query));
}

// GET /api/v1/admin/service-requests/:requestId   (audited: shows the customer's name and phone)
export async function adminDetail(req, res) {
  res.json({ request: await service.getRequest(req.validated.params.requestId, req.staff.id) });
}

// POST /api/v1/admin/service-requests/:requestId/review
export async function startReview(req, res) {
  res.json(await service.startReview(req.validated.params.requestId, req.staff.id));
}

// POST /api/v1/admin/service-requests/:requestId/reject  { reason? }
export async function reject(req, res) {
  const { requestId } = req.validated.params;
  res.json(await service.rejectRequest(requestId, req.staff.id, req.validated.body.reason));
}

// POST /api/v1/admin/service-requests/:requestId/create-service  (the admin service body, ADR-023)
export async function createService(req, res) {
  const { requestId } = req.validated.params;
  res
    .status(201)
    .json(await service.createServiceFromRequest(requestId, req.staff.id, req.validated.body));
}

// POST /api/v1/admin/service-requests/:requestId/notified
export async function markNotified(req, res) {
  res.json(await service.markNotified(req.validated.params.requestId, req.staff.id));
}
