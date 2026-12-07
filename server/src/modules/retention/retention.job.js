import { startJob } from '../../jobs/runner.js';
import { RETENTION_EVERY_MS } from './retention.policy.js';
import { runRetention } from './retention.service.js';

// Review S3 (ADR-042): removes personal data that is past its retention period.
export function startRetentionJob() {
  return startJob({ name: 'data-retention', everyMs: RETENTION_EVERY_MS, run: runRetention });
}
