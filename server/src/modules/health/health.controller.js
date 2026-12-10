import { logger } from '../../shared/logger.js';
import * as healthService from './health.service.js';

// The server is running (nothing else is checked).
export function liveness(req, res) {
  res.json({ status: 'ok' });
}

// The server can reach Postgres and Redis: 200 if yes, 503 if not.
export async function readiness(req, res) {
  const { ok, checks } = await healthService.checkReadiness();
  // The answer says only up/down; the log line is what the operator and the alerts read (T8.3).
  if (!ok) logger.warn({ checks }, 'readiness check failed');
  res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', checks });
}
