import { prisma } from '../../database/prisma.js';
import { LEASE_MINUTES, MAX_ATTEMPTS, STALE_HOURS } from './email.policy.js';

// Reads and writes of the email outbox worker (T5.4, ADR-040). The rows are written by the state changes themselves
// (payments, sweeper, refund worker), in the same transaction (ADR-014). Every statement here commits on its own: no
// transaction and no row lock is ever held while the provider is called.

// Picks ONE due row and leases it, in one statement. SKIP LOCKED: two workers (or two app instances) never get the same
// row. `attempts` is counted NOW, before the provider is called, so a crash during the call still counts, and the
// lease keeps everybody else away until it ends. The returned `attempts` is the fencing token for finishing the row.
// `stale` is decided with the database clock (product decision 3).
export async function claimNext(db = prisma) {
  const rows = await db.$queryRaw`
    UPDATE email_outbox
    SET attempts = attempts + 1,
        next_attempt_at = now() + (${LEASE_MINUTES}::int * interval '1 minute')
    WHERE id = (
      SELECT id FROM email_outbox
      WHERE status = 'PENDING'::"EmailStatus"
        AND next_attempt_at <= now()
        AND attempts < ${MAX_ATTEMPTS}::int
      ORDER BY next_attempt_at, id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id,
              kind::text AS kind,
              to_email AS "toEmail",
              template_data AS "templateData",
              attempts,
              (kind = 'BOOKING_CONFIRMED'::"EmailKind"
               AND created_at <= now() - (${STALE_HOURS.BOOKING_CONFIRMED}::int * interval '1 hour')) AS stale
  `;
  return rows[0] ?? null;
}

// Rows whose attempts are used up and whose lease has ended: the process died during the last attempt.
export function listExhausted(db = prisma) {
  return db.$queryRaw`
    SELECT id, attempts FROM email_outbox
    WHERE status = 'PENDING'::"EmailStatus"
      AND attempts >= ${MAX_ATTEMPTS}::int
      AND next_attempt_at <= now()
    ORDER BY id
    LIMIT 50
  `;
}

// The three ways an attempt ends. Each is FENCED on `attempts`: only the worker holding the current lease may finish
// the row. A slow worker whose lease expired (another worker has claimed the row since) changes nothing and gets 0.

export function markSent(id, attempts, providerMessageId, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET status = 'SENT'::"EmailStatus", sent_at = now(), provider_message_id = ${providerMessageId},
        last_error_code = NULL
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts = ${attempts}
  `;
}

export function markFailed(id, attempts, errorCode, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET status = 'FAILED'::"EmailStatus", last_error_code = ${errorCode}
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts = ${attempts}
  `;
}

export function scheduleRetry(id, attempts, delayMinutes, errorCode, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET next_attempt_at = now() + (${delayMinutes}::int * interval '1 minute'), last_error_code = ${errorCode}
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts = ${attempts}
  `;
}
