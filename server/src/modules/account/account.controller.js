// HTTP only (T7.5, ADR-046). Behind requireStaff and requirePasswordChanged; any role. The account is ALWAYS
// req.staff.id: no route takes an id.
import * as service from './account.service.js';

// GET /api/v1/me
export async function getAccount(req, res) {
  res.json({ account: await service.getAccount(req.staff.id) });
}

// PATCH /api/v1/me   body: { fullName?, email?, currentPassword? }   (CSRF checked in app.js)
// A new email is only REQUESTED here: the answer carries pendingEmail until the link is opened (ADR-047).
export async function updateAccount(req, res) {
  res.json({ account: await service.updateAccount(req.staff.id, req.validated.body) });
}

// POST /api/v1/me/email/confirm   body: { token }   (ADR-047)
export async function confirmEmail(req, res) {
  res.json({ account: await service.confirmEmail(req.staff.id, req.validated.body.token) });
}

// DELETE /api/v1/me/email/pending   (ADR-047)
export async function cancelEmailChange(req, res) {
  res.json({ account: await service.cancelEmailChange(req.staff.id) });
}
