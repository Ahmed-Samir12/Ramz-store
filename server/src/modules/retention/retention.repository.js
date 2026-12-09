// @ts-check
import { prisma } from '../../database/prisma.js';

/** @typedef {import('../../database/types.js').Db} Db */

// Review S3 (ADR-042): deletes webhook dedupe rows received more than `days` days ago, at most `limit` per call.
// After deletion a replay of that event is no longer stopped by the dedupe, which is fine: Resend's signature refuses a
// timestamp older than 5 minutes, and a Moyasar replay is re-checked against the gateway and moves nothing that already
// moved (conditional updates). Returns how many rows were deleted.
/**
 * @param {{ days: number, limit: number }} options
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function deleteOldWebhookEvents({ days, limit }, db = prisma) {
  // MATERIALIZED: the batch is picked once (see tickets.repository.js anonymizeClosed).
  return db.$executeRaw`
    WITH batch AS MATERIALIZED (
      SELECT id FROM webhook_events
      WHERE received_at < now() - make_interval(days => ${days}::int)
      ORDER BY received_at
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM webhook_events
    WHERE id IN (SELECT id FROM batch)
  `;
}

// T8.4, ADR-055 (plan decision Q15): removes the customer's name, phone and email from monthly package agreements that
// ended (EXPIRED or CANCELLED) more than `months` months ago, at most `limit` per call. "Ended" is the end of the last
// period, or the creation date for an agreement that never started. Returns how many agreements were anonymized.
/**
 * @param {{ months: number, limit: number }} options
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function anonymizeOldAgreements({ months, limit }, db = prisma) {
  // MATERIALIZED: the batch is picked once (see tickets.repository.js anonymizeClosed).
  return db.$executeRaw`
    WITH batch AS MATERIALIZED (
      SELECT id FROM monthly_package_agreements
      WHERE anonymized_at IS NULL
        AND status IN ('EXPIRED', 'CANCELLED')
        AND coalesce(current_period_end_at, created_at) < now() - make_interval(months => ${months}::int)
      ORDER BY created_at
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED
    )
    UPDATE monthly_package_agreements
    SET customer_name = '', customer_phone = '', customer_email = '', anonymized_at = now()
    WHERE id IN (SELECT id FROM batch)
  `;
}
