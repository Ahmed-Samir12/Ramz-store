// The background jobs this app is expected to run, and how often (T8.3). The alert rules call a job stale when it
// has not succeeded for 2 intervals plus 5 minutes. A test checks this list against every startJob() in src/.
import { config } from '../../config.js';
import { EXPIRY_JOB_EVERY_MS } from '../booking/booking.policy.js';
import { EMAIL_EVERY_MS } from '../notifications/email.policy.js';
import { RECONCILE_EVERY_MS } from '../payments/payments.policy.js';
import { REFUND_EVERY_MS } from '../refunds/refunds.policy.js';
import { RETENTION_EVERY_MS } from '../retention/retention.policy.js';
import { DRAIN_EVERY_MS } from '../tickets/assignment.policy.js';
import { SWEEP_EVERY_MS } from '../tickets/timeout.policy.js';

// critical: the job moves money or customer bookings; a stopped one costs money or a customer.
export function expectedJobs(cfg = config) {
  return [
    { name: 'unpaid-ticket-expiry', everyMs: EXPIRY_JOB_EVERY_MS, critical: true },
    { name: 'assignment-drain', everyMs: DRAIN_EVERY_MS, critical: false },
    { name: 'ticket-timeout-sweeper', everyMs: SWEEP_EVERY_MS, critical: true },
    { name: 'data-retention', everyMs: RETENTION_EVERY_MS, critical: false },
    ...(cfg.moyasar.enabled
      ? [
          { name: 'payment-reconcile', everyMs: RECONCILE_EVERY_MS, critical: true },
          { name: 'refund-worker', everyMs: REFUND_EVERY_MS, critical: true },
        ]
      : []),
    ...(cfg.email.enabled
      ? [{ name: 'email-worker', everyMs: EMAIL_EVERY_MS, critical: false }]
      : []),
  ];
}

export const staleAfterMs = (everyMs) => 2 * everyMs + 5 * 60 * 1000;
