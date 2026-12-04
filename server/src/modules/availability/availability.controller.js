// HTTP only. The employee id is ALWAYS req.staff.id (from the session and the database), never from the request.
import * as service from './availability.service.js';

// POST /api/v1/staff/heartbeat
export async function heartbeat(req, res) {
  const { presence } = await service.heartbeat(req.staff.id);
  res.json({ presence });
}

// POST /api/v1/staff/presence   body: { pref: 'AVAILABLE' | 'AWAY' }
export async function setPresence(req, res) {
  const { presence } = await service.setPreference(req.staff.id, req.validated.body.pref);
  res.json({ presence });
}

// GET /api/v1/admin/availability
export async function board(req, res) {
  res.json(await service.getBoard());
}
