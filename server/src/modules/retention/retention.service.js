import { prisma } from '../../database/prisma.js';
import { logger } from '../../shared/logger.js';
import { clearFinished } from '../notifications/email.repository.js';
import { anonymizeClosed } from '../tickets/tickets.repository.js';
import {
  BATCH_SIZE,
  EMAIL_DATA_DAYS,
  MAX_BATCHES_PER_RUN,
  SERVICE_REQUEST_DATA_MONTHS,
  TICKET_DATA_MONTHS,
  WEBHOOK_EVENT_DAYS,
} from './retention.policy.js';
import { anonymizeOldAgreements, deleteOldWebhookEvents } from './retention.repository.js';
import { anonymizeOld as anonymizeOldServiceRequests } from '../service-requests/service-requests.repository.js';

// Review S3 (ADR-042). Each step is a bounded statement that commits on its own; a crash halfway leaves every row
// either done or untouched, and the next run carries on. Safe with several app instances (SKIP LOCKED).

async function drain(step) {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES_PER_RUN; i += 1) {
    const done = await step();
    total += done;
    if (done < BATCH_SIZE) break;
  }
  return total;
}

export async function runRetention() {
  const counts = {
    emails: await drain(() => clearFinished({ days: EMAIL_DATA_DAYS, limit: BATCH_SIZE })),
    webhookEvents: await drain(() =>
      deleteOldWebhookEvents({ days: WEBHOOK_EVENT_DAYS, limit: BATCH_SIZE }),
    ),
    tickets: await drain(() =>
      anonymizeClosed(prisma, { months: TICKET_DATA_MONTHS, limit: BATCH_SIZE }),
    ),
    // Plan decision Q15: the same 24 months as tickets (T8.4, ADR-055).
    agreements: await drain(() =>
      anonymizeOldAgreements({ months: TICKET_DATA_MONTHS, limit: BATCH_SIZE }),
    ),
    // ADR-066: customer service requests, 24 months after they were sent (SERVICE_REQUEST_DATA_MONTHS).
    serviceRequests: await drain(() =>
      anonymizeOldServiceRequests({ months: SERVICE_REQUEST_DATA_MONTHS, limit: BATCH_SIZE }),
    ),
  };
  // Counts only: never an id list, never customer data.
  if (Object.values(counts).some((n) => n > 0)) {
    logger.info({ event: 'retention_run', ...counts }, 'old personal data removed');
  }
  return counts;
}
