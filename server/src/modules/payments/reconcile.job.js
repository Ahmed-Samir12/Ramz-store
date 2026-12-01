import { startJob } from '../../jobs/runner.js';
import { RECONCILE_EVERY_MS } from './payments.policy.js';
import { reconcilePendingPayments } from './payments.service.js';

// T3.5: a missed webhook never leaves a paid customer with an unpaid ticket.
export function startReconcileJob() {
  return startJob({
    name: 'payment-reconcile',
    everyMs: RECONCILE_EVERY_MS,
    run: reconcilePendingPayments,
  });
}
