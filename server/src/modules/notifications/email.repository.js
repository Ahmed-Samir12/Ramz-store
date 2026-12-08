// @ts-check
import { prisma } from '../../database/prisma.js';
import { LEASE_MINUTES, MAX_ATTEMPTS, STALE_HOURS } from './email.policy.js';

/** @typedef {import('../../database/types.js').Db} Db */
/** @typedef {'BOOKING_CONFIRMED' | 'TICKET_TIMED_OUT' | 'TICKET_REFUNDED' | 'STAFF_EMAIL_CONFIRM' | 'STAFF_EMAIL_CHANGE_NOTICE'} EmailKind */
/**
 * @typedef {object} EmailClaim A leased outbox row: `attempts` is the fencing token for finishing it.
 * @property {number} id
 * @property {EmailKind} kind
 * @property {string} toEmail
 * @property {Record<string, unknown>} templateData
 * @property {number} attempts
 * @property {boolean} stale
 */
/**
 * @typedef {object} OutboxRow
 * @property {number} id
 * @property {string} status
 * @property {number} attempts
 * @property {string | null} lastErrorCode
 * @property {string | null} providerMessageId
 */

// Reads and writes of the email outbox worker (T5.4, ADR-040). The rows are written by the state changes themselves
// (payments, sweeper, refund worker), in the same transaction (ADR-014). Every statement here commits on its own: no
// transaction and no row lock is ever held while the provider is called.

// Picks ONE due row and leases it, in one statement. SKIP LOCKED: two workers (or two app instances) never get the same
// row. `attempts` is counted NOW, before the provider is called, so a crash during the call still counts, and the
// lease keeps everybody else away until it ends. The returned `attempts` is the fencing token for finishing the row.
// `stale` is decided with the database clock (product decision 3).
/**
 * @param {Db} [db]
 * @returns {Promise<EmailClaim | null>}
 */
export async function claimNext(db = prisma) {
  /** @type {EmailClaim[]} */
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
              ((kind = 'BOOKING_CONFIRMED'::"EmailKind"
                AND created_at <= now() - (${STALE_HOURS.BOOKING_CONFIRMED}::int * interval '1 hour'))
               OR (kind = 'STAFF_EMAIL_CONFIRM'::"EmailKind"
                AND created_at <= now() - (${STALE_HOURS.STAFF_EMAIL_CONFIRM}::int * interval '1 hour'))) AS stale
  `;
  return rows[0] ?? null;
}

// Rows whose attempts are used up and whose lease has ended: the process died during the last attempt.
/**
 * @param {Db} [db]
 * @returns {Promise<{ id: number, attempts: number }[]>}
 */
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

// ADR-047: a finished STAFF_EMAIL_CONFIRM row has its template_data (the confirmation token) blanked at once by
// markSent and markFailed: the token is needed only until the email is out, and is never rendered again after that.
// The three ways an attempt ends. Each is FENCED on `attempts`: only the worker holding the current lease may finish
// the row. A slow worker whose lease expired (another worker has claimed the row since) changes nothing and gets 0.

/**
 * @param {number} id
 * @param {number} attempts the fencing token from the claim
 * @param {string | null} providerMessageId
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function markSent(id, attempts, providerMessageId, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET status = 'SENT'::"EmailStatus", sent_at = now(), provider_message_id = ${providerMessageId},
        last_error_code = NULL,
        template_data = CASE WHEN kind = 'STAFF_EMAIL_CONFIRM'::"EmailKind" THEN '{}'::jsonb ELSE template_data END
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts = ${attempts}
  `;
}

/**
 * @param {number} id
 * @param {number} attempts the fencing token from the claim
 * @param {string} errorCode
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function markFailed(id, attempts, errorCode, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET status = 'FAILED'::"EmailStatus", last_error_code = ${errorCode},
        template_data = CASE WHEN kind = 'STAFF_EMAIL_CONFIRM'::"EmailKind" THEN '{}'::jsonb ELSE template_data END
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts = ${attempts}
  `;
}

/**
 * @param {number} id
 * @param {number} attempts the fencing token from the claim
 * @param {number} delayMinutes
 * @param {string} errorCode
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function scheduleRetry(id, attempts, delayMinutes, errorCode, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET next_attempt_at = now() + (${delayMinutes}::int * interval '1 minute'), last_error_code = ${errorCode}
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts = ${attempts}
  `;
}

// ---- retention (review S3, ADR-042) ---------------------------------------------------------------------------------

// Review S3 (ADR-042): blanks the address and the template data (the customer's name, the ticket code) of emails that
// finished (SENT or FAILED) more than `days` days ago, at most `limit` per call. The row itself stays: kind, status,
// attempts, provider id and error code are the delivery history. Returns how many rows were cleared.
/**
 * @param {{ days: number, limit: number }} options
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function clearFinished({ days, limit }, db = prisma) {
  // MATERIALIZED: the batch is picked once (see tickets.repository.js anonymizeClosed).
  return db.$executeRaw`
    WITH batch AS MATERIALIZED (
      SELECT id FROM email_outbox
      WHERE status IN ('SENT', 'FAILED')
        AND to_email <> ''
        AND created_at < now() - make_interval(days => ${days}::int)
      ORDER BY created_at
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED
    )
    UPDATE email_outbox
    SET to_email = '', template_data = '{}'::jsonb
    WHERE id IN (SELECT id FROM batch)
  `;
}

// ---- developer send test (scripts/email-send-test.js) ---------------------------------------------------------------

// A fake email row without a ticket (ticket_id is nullable), due now.
/**
 * @param {{ kind: EmailKind, toEmail: string, templateData: Record<string, unknown> }} email
 * @param {Db} [db]
 * @returns {Promise<number>} the new row's id
 */
export async function insertTestEmail({ kind, toEmail, templateData }, db = prisma) {
  /** @type {{ id: number }[]} */
  const rows = await db.$queryRaw`
    INSERT INTO email_outbox (kind, to_email, template_data)
    VALUES (${kind}::"EmailKind", ${toEmail}, ${JSON.stringify(templateData)}::jsonb)
    RETURNING id
  `;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('email_outbox insert returned no row');
  return id;
}

// Leases ONE given row, like claimNext() but by id, so the send test never picks up other queued emails (a development
// database can hold rows with real-looking addresses).
/**
 * @param {number} id
 * @param {Db} [db]
 * @returns {Promise<EmailClaim | null>}
 */
export async function claimById(id, db = prisma) {
  /** @type {EmailClaim[]} */
  const rows = await db.$queryRaw`
    UPDATE email_outbox
    SET attempts = attempts + 1,
        next_attempt_at = now() + (${LEASE_MINUTES}::int * interval '1 minute')
    WHERE id = ${id} AND status = 'PENDING'::"EmailStatus" AND attempts < ${MAX_ATTEMPTS}::int
    RETURNING id, kind::text AS kind, to_email AS "toEmail", template_data AS "templateData", attempts,
              false AS stale
  `;
  return rows[0] ?? null;
}

/**
 * @param {number} id
 * @param {Db} [db]
 * @returns {Promise<OutboxRow | null>}
 */
export async function readOutboxRow(id, db = prisma) {
  /** @type {OutboxRow[]} */
  const rows = await db.$queryRaw`
    SELECT id, status::text AS status, attempts, last_error_code AS "lastErrorCode",
           provider_message_id AS "providerMessageId"
    FROM email_outbox WHERE id = ${id}
  `;
  return rows[0] ?? null;
}

// Makes a TEST row (no ticket) pending and due again, as if its first answer had been lost. Rows of real tickets are
// never touched: 0 is returned for them.
/**
 * @param {number} id
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function resetTestEmail(id, db = prisma) {
  return db.$executeRaw`
    UPDATE email_outbox
    SET status = 'PENDING'::"EmailStatus", sent_at = NULL, provider_message_id = NULL, next_attempt_at = now()
    WHERE id = ${id} AND ticket_id IS NULL
  `;
}
