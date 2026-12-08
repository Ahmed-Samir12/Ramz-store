// HTTP only (T7.5, ADR-046). Behind requireStaff and requirePasswordChanged; any role. The account is ALWAYS
// req.staff.id: no route takes an id.
import * as service from './account.service.js';

// GET /api/v1/me
export async function getAccount(req, res) {
  res.json({ account: await service.getAccount(req.staff.id) });
}

// PATCH /api/v1/me   body: { fullName?, email?, currentPassword? }   (CSRF checked in app.js)
export async function updateAccount(req, res) {
  res.json({ account: await service.updateAccount(req.staff.id, req.validated.body) });
}
