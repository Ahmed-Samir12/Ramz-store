import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { NotFoundError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import * as repo from './email.repository.js';

// Bounces and complaints (T5.5, ADR-041, product decisions 5 and 7). An address is suppressed only for a PERMANENT
// bounce or a spam complaint; a transient or unclassified bounce is logged and the address stays usable.

// Resend's docs spell it 'Permanent' (webhook payload) and 'permanent' (event guide): compare without case. To be
// confirmed against a real payload (runbook, sandbox test).
const isPermanent = (type) => typeof type === 'string' && type.toLowerCase() === 'permanent';
const SUPPRESSING = { 'email.bounced': 'BOUNCED', 'email.complained': 'COMPLAINED' };
const safeLabel = (value) =>
  typeof value === 'string' && /^[A-Za-z_ ]{1,40}$/.test(value) ? value : 'unknown';

// One verified webhook delivery. Returns what happened, for the log and the tests:
// 'duplicate' | 'ignored' | 'unknown_message' | 'not_suppressed' | 'suppressed'
export async function handleResendEvent({ eventId, event }) {
  return runInTransaction(async (tx) => {
    if (!(await repo.recordResendEvent(eventId, event.type, tx))) return 'duplicate';

    const reason = SUPPRESSING[event.type];
    if (!reason || !event.data) return 'ignored';

    if (reason === 'BOUNCED' && !isPermanent(event.data.bounce?.type)) {
      logger.info(
        { event: 'email_bounce_not_suppressed', bounceType: safeLabel(event.data.bounce?.type) },
        'non-permanent bounce: address kept',
      );
      return 'not_suppressed';
    }

    // The address comes from our own row, never from the payload: an event about an email we did not send (another
    // app on the same Resend team, or a row not yet marked SENT) changes nothing.
    const row = await repo.findByProviderMessageId(event.data.email_id, tx);
    if (!row) {
      logger.warn(
        { event: 'email_event_unknown_message', type: event.type },
        'event for an unknown email',
      );
      return 'unknown_message';
    }
    // Review S3 (ADR-042): the retention job blanks the address of a finished email after 30 days. A complaint that
    // late has no address to suppress; answering 2xx stops Resend from retrying an event we can never apply.
    if (!row.toEmail) {
      logger.info(
        { event: 'email_event_address_removed', outboxId: row.id, type: event.type },
        'event for an email whose address was already removed',
      );
      return 'address_removed';
    }
    await repo.suppress(
      {
        email: row.toEmail,
        reason,
        ticketId: row.ticketId,
        providerMessageId: event.data.email_id,
      },
      tx,
    );
    logger.warn(
      { event: 'email_suppressed', outboxId: row.id, ticketId: row.ticketId, reason },
      'address will not be emailed again',
    );
    return 'suppressed';
  });
}

// "sara.k@gmail.com" -> "s***@gmail.com". Enough to recognise a typo in the domain, not enough to contact anyone.
export function maskEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

const iso = (date) => (date ? new Date(date).toISOString() : null);

export async function listEmailProblems(limit) {
  const rows = await repo.listSuppressions(limit);
  return {
    items: rows.map((r) => ({
      maskedEmail: maskEmail(r.email),
      reason: r.reason,
      ticketId: r.ticketId,
      publicCode: r.publicCode,
      firstSeenAt: iso(r.createdAt),
      lastSeenAt: iso(r.updatedAt),
    })),
  };
}

// The full address of a ticket whose address is suppressed (decision 5), audited in the same transaction.
export async function revealEmail(adminId, ticketId) {
  return runInTransaction(async (tx) => {
    const row = await repo.readSuppressedEmail(ticketId, tx);
    if (!row) throw new NotFoundError();
    await recordAudit(tx, {
      actorId: adminId,
      action: 'ticket.email_viewed',
      targetType: 'ticket',
      targetId: ticketId,
    });
    return {
      ticketId: row.ticketId,
      publicCode: row.publicCode,
      email: row.email,
      reason: row.reason,
    };
  });
}
