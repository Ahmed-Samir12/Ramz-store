import { startJob } from '../../jobs/runner.js';
import { REFUND_EVERY_MS } from './refunds.policy.js';
import { runRefundWorker } from './refunds.service.js';

// T4.10: pays out the queued refunds. Safe with several app instances (the claim uses SKIP LOCKED).
export function startRefundJob() {
  return startJob({ name: 'refund-worker', everyMs: REFUND_EVERY_MS, run: runRefundWorker });
}
