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
