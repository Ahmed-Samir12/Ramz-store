import { startJob } from '../../jobs/runner.js';
import { DRAIN_EVERY_MS } from './assignment.policy.js';
import { drainWaitingBranches } from './assignment.trigger.js';

// Repairs any missed trigger (a crash between payment and assignment, a restart, an employee who came online).
export function startAssignmentJob() {
  return startJob({ name: 'assignment-drain', everyMs: DRAIN_EVERY_MS, run: drainWaitingBranches });
}
