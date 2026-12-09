import { startJob } from '../../jobs/runner.js';
import { runAlertCheck } from './alert.service.js';

export const ALERT_EVERY_MS = 60 * 1000;

// T8.3, ADR-054. Its own heartbeat is watched from outside (the dead-man's switch), not by itself.
export function startAlertJob() {
  return startJob({ name: 'alert-check', everyMs: ALERT_EVERY_MS, run: () => runAlertCheck() });
}
