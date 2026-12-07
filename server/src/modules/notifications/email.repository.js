// @ts-check
import { prisma } from '../../database/prisma.js';
import { LEASE_MINUTES, MAX_ATTEMPTS, STALE_HOURS } from './email.policy.js';

/** @typedef {import('../../database/types.js').Db} Db */
/** @typedef {'BOOKING_CONFIRMED' | 'TICKET_TIMED_OUT' | 'TICKET_REFUNDED'} EmailKind */
/**
 * @typedef {object} EmailClaim A leased outbox row: `attempts` is the fencing token for finishing it.
 * @property {number} id
 * @property {EmailKind} kind
 * @property {string} toEmail
 * @property {Record<string, unknown>} templateData
 * @property {number} attempts
 * @property {boolean} stale
 */
/** @typedef {{ id: number, ticketId: number | null, toEmail: string }} SentEmailRow */
/**
 * @typedef {object} SuppressionRow
 * @property {string} email
 * @property {'BOUNCED' | 'COMPLAINED'} reason
 * @property {Date} createdAt
 * @property {Date} updatedAt
 * @property {number | null} ticketId
 * @property {string | null} publicCode
 */
/** @typedef {{ ticketId: number, publicCode: string, email: string, reason: 'BOUNCED' | 'COMPLAINED' }} SuppressedEmail */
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
              (kind = 'BOOKING_CONFIRMED'::"EmailKind"
               AND created_at <= now() - (${STALE_HOURS.BOOKING_CONFIRMED}::int * interval '1 hour')) AS stale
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
        last_error_code = NULL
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
    SET status = 'FAILED'::"EmailStatus", last_error_code = ${errorCode}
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

// ---- bounces and complaints (T5.5, ADR-041) -------------------------------------------------------------------------

// true when this webhook delivery is new; false when Resend (Svix) already delivered it.
/**
 * @param {string} eventId
 * @param {string} type
 * @param {Db} [db]
 * @returns {Promise<boolean>}
 */
export async function recordResendEvent(eventId, type, db = prisma) {
  /** @type {{ id: number }[]} */
  const rows = await db.$queryRaw`
    INSERT INTO webhook_events (provider, event_id, type) VALUES ('resend', ${eventId}, ${type})
    ON CONFLICT (provider, event_id) DO NOTHING
    RETURNING id
  `;
  return rows.length === 1;
}

// Review S3 (ADR-042): blanks the address and the template data (the customer's name, the ticket code) of emails that
// finished (SENT or FAILED) more than `days` days ago, at most `limit` per call. The row itself stays: kind, status,
// attempts, provider id and error code are the delivery history. A complaint that arrives after this can no longer
// suppress the address (suppression.service.js answers 'address_removed'). Returns how many rows were cleared.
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

/**
 * @param {string} providerMessageId
 * @param {Db} [db]
 * @returns {Promise<SentEmailRow | null>}
 */
export async function findByProviderMessageId(providerMessageId, db = prisma) {
  /** @type {SentEmailRow[]} */
  const rows = await db.$queryRaw`
    SELECT id, ticket_id AS "ticketId", to_email AS "toEmail"
    FROM email_outbox WHERE provider_message_id = ${providerMessageId}
  `;
  return rows[0] ?? null;
}

// One row per mailbox (lower-cased). A later event updates the reason and the ticket: the newest problem is shown.
/**
 * @param {{ email: string, reason: 'BOUNCED' | 'COMPLAINED', ticketId: number | null, providerMessageId: string }} row
 * @param {Db} [db]
 * @returns {Promise<number>}
 */
export function suppress({ email, reason, ticketId, providerMessageId }, db = prisma) {
  return db.$executeRaw`
    INSERT INTO email_suppressions (email, reason, ticket_id, provider_message_id)
    VALUES (lower(${email}), ${reason}, ${ticketId}, ${providerMessageId})
    ON CONFLICT (email) DO UPDATE
    SET reason = EXCLUDED.reason,
        ticket_id = COALESCE(EXCLUDED.ticket_id, email_suppressions.ticket_id),
        provider_message_id = EXCLUDED.provider_message_id,
        updated_at = now()
  `;
}

/**
 * @param {string} email
 * @param {Db} [db]
 * @returns {Promise<boolean>}
 */
export async function isSuppressed(email, db = prisma) {
  /** @type {unknown[]} */
  const rows = await db.$queryRaw`
    SELECT 1 FROM email_suppressions WHERE email = lower(${email})
  `;
  return rows.length === 1;
}

// The admin "email problems" list. The address leaves this function only masked (product decision 5): the full one
// needs readSuppressedEmail, which the service audits.
/**
 * @param {number} limit
 * @param {Db} [db]
 * @returns {Promise<SuppressionRow[]>}
 */
export function listSuppressions(limit, db = prisma) {
  return db.$queryRaw`
    SELECT s.email, s.reason, s.created_at AS "createdAt", s.updated_at AS "updatedAt",
           t.id AS "ticketId", t.public_code AS "publicCode"
    FROM email_suppressions s
    LEFT JOIN tickets t ON t.id = s.ticket_id
    ORDER BY s.updated_at DESC, s.email
    LIMIT ${limit}::int
  `;
}

// The ticket's address, only when that address is suppressed (an admin has no reason to read the others).
/**
 * @param {number} ticketId
 * @param {Db} [db]
 * @returns {Promise<SuppressedEmail | null>}
 */
export async function readSuppressedEmail(ticketId, db = prisma) {
  /** @type {SuppressedEmail[]} */
  const rows = await db.$queryRaw`
    SELECT t.id AS "ticketId", t.public_code AS "publicCode", t.customer_email AS email, s.reason
    FROM tickets t
    JOIN email_suppressions s ON s.email = lower(t.customer_email)
    WHERE t.id = ${ticketId}
  `;
  return rows[0] ?? null;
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
