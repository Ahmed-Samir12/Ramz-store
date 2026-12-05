import { startJob } from '../../jobs/runner.js';
import { SWEEP_EVERY_MS } from './timeout.policy.js';
import { sweepExpiredTickets } from './timeout.service.js';

// T4.9: every minute, ticket deadlines are enforced. Safe with several app instances (SKIP LOCKED).
export function startTimeoutJob() {
  return startJob({
    name: 'ticket-timeout-sweeper',
    everyMs: SWEEP_EVERY_MS,
    run: sweepExpiredTickets,
  });
}
