import { startJob } from '../../jobs/runner.js';
import { EMAIL_EVERY_MS } from './email.policy.js';
import { runEmailWorker } from './email.service.js';

// T5.4: sends the email outbox. Safe with several app instances (the claim uses SKIP LOCKED and a lease).
export function startEmailJob() {
  return startJob({ name: 'email-worker', everyMs: EMAIL_EVERY_MS, run: runEmailWorker });
}
