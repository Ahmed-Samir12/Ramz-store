import * as healthService from './health.service.js';

// The server is running (nothing else is checked).
export function liveness(req, res) {
  res.json({ status: 'ok' });
}

// The server can reach Postgres and Redis: 200 if yes, 503 if not.
export async function readiness(req, res) {
  const { ok, checks } = await healthService.checkReadiness();
  res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', checks });
}
