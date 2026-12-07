import { z } from 'zod';
import { config } from '../../config.js';
import { logger } from '../../shared/logger.js';
import {
  EMAILS_PER_RUN,
  MAX_ATTEMPTS,
  classify,
  errorCode,
  idempotencyKey,
  retryDelayMinutes,
} from './email.policy.js';
import { ProviderError, sendEmail } from './email.provider.js';
import * as repo from './email.repository.js';
import { TemplateError, render } from './email.templates.js';

// T5.4 / ADR-014 / ADR-040. Sends the rows of email_outbox. The guarantee is AT-LEAST-ONCE attempts made effectively
// once by the provider's idempotency key:
//  1. claim + lease + attempt count in one committed statement BEFORE the network call (no lock held during it);
//  2. render from template_data only (no other database read);
//  3. send with `ramz-email-<id>`, the same key for every attempt, so a retry after an unknown outcome (crash, timeout,
//     a failed "mark SENT") returns the first answer instead of sending again;
//  4. finish with a statement fenced on the attempt number.
// Logs carry ids, kinds and codes only: never an address, a name or a ticket code.

const address = z.string().max(254).pipe(z.email());
const validAddress = (value) => address.safeParse(value).success && !/[\r\n]/.test(value);

const trackUrl = () => new URL('/track', config.baseUrl).toString();

async function fail(claim, code, level = 'error') {
  const done = await repo.markFailed(claim.id, claim.attempts, code);
  if (done) {
    logger[level](
      { event: 'email_failed', outboxId: claim.id, kind: claim.kind, code },
      'email will not be sent: needs a person',
    );
  }
  return { result: 'failed' };
}

async function retryLater(claim, code, retryAfterSeconds) {
  if (claim.attempts >= MAX_ATTEMPTS) return fail(claim, code);
  const delayMinutes = retryDelayMinutes(claim.attempts, retryAfterSeconds);
  await repo.scheduleRetry(claim.id, claim.attempts, delayMinutes, code);
  logger.warn(
    {
      event: 'email_retry',
      outboxId: claim.id,
      kind: claim.kind,
      code,
      attempts: claim.attempts,
      delayMinutes,
    },
    'email will be retried',
  );
  return { result: 'retry' };
}

// One attempt for a row claimNext() just leased. Returns { result, stop } where result is 'sent' | 'retry' |
// 'failed' and `stop` asks the run to end (the provider is unwell or our configuration is wrong: do not hammer it).
// A database error THROWS: the lease makes the row due again later, and the idempotency key makes that retry safe
// even if the provider had already accepted the email.
export async function attemptEmail(claim) {
  if (claim.stale) {
    // Product decision 3: an old booking confirmation is not worth sending. Info, not error: it is a rule, not a fault.
    await repo.markFailed(claim.id, claim.attempts, 'STALE');
    logger.info(
      { event: 'email_stale', outboxId: claim.id, kind: claim.kind },
      'old email not sent',
    );
    return { result: 'failed' };
  }

  let message;
  try {
    message = render(claim.kind, claim.templateData, { trackUrl: trackUrl() });
  } catch (err) {
    if (err instanceof TemplateError)
      return fail(claim, `TEMPLATE_${err.reason.toUpperCase()}`.slice(0, 60));
    throw err;
  }
  if (!validAddress(claim.toEmail)) return fail(claim, 'INVALID_ADDRESS');
  // T5.5 (ADR-041): a permanent bounce or a complaint on this address. Sending again hurts the domain's reputation.
  if (await repo.isSuppressed(claim.toEmail)) return fail(claim, 'SUPPRESSED', 'warn');

  let sent;
  try {
    sent = await sendEmail({
      to: claim.toEmail,
      ...message,
      idempotencyKey: idempotencyKey(claim.id),
      tags: [
        { name: 'kind', value: claim.kind.toLowerCase() },
        { name: 'outbox_id', value: String(claim.id) },
      ],
    });
  } catch (err) {
    if (!(err instanceof ProviderError)) throw err;
    const failure = { status: err.status, name: err.providerName };
    const code = errorCode(failure);
    switch (classify(failure)) {
      case 'permanent':
        return fail(claim, code);
      case 'idempotency':
        return fail(claim, 'IDEMPOTENCY_PAYLOAD_CHANGED');
      case 'config':
        logger.error(
          { event: 'email_provider_config', outboxId: claim.id, code },
          'the email provider refused our key or domain: check RESEND_API_KEY and the sending domain',
        );
        return { ...(await retryLater(claim, code, err.retryAfterSeconds)), stop: true };
      default:
        return { ...(await retryLater(claim, code, err.retryAfterSeconds)), stop: true };
    }
  }

  const done = await repo.markSent(claim.id, claim.attempts, sent.id);
  if (done) {
    logger.info(
      { event: 'email_sent', outboxId: claim.id, kind: claim.kind, attempts: claim.attempts },
      'email sent',
    );
  } else {
    // Our lease ended before we finished and another attempt owns the row now. It sends with the same key, so the
    // provider answers it without a second email.
    logger.warn(
      { event: 'email_finish_stale', outboxId: claim.id },
      'email finished after its lease',
    );
  }
  return { result: 'sent' };
}

// The job: close the rows whose attempts ran out, then work through the due rows, a bounded number per run, and stop
// early when the provider is unwell.
export async function runEmailWorker() {
  const counts = { sent: 0, retry: 0, failed: 0, errors: 0 };

  for (const row of await repo.listExhausted()) {
    if (await repo.markFailed(row.id, row.attempts, 'ATTEMPTS_EXHAUSTED')) {
      counts.failed += 1;
      logger.error(
        { event: 'email_failed', outboxId: row.id, code: 'ATTEMPTS_EXHAUSTED' },
        'email will not be sent: needs a person',
      );
    }
  }

  for (let i = 0; i < EMAILS_PER_RUN; i += 1) {
    const claim = await repo.claimNext();
    if (!claim) break;
    try {
      const { result, stop } = await attemptEmail(claim);
      counts[result] += 1;
      if (stop) break;
    } catch (err) {
      counts.errors += 1;
      logger.error(
        { err, outboxId: claim.id, event: 'email_attempt_error' },
        'email attempt failed; it is retried when its lease ends',
      );
    }
  }
  logger.debug({ event: 'email_run', ...counts }, 'email run finished');
  return counts;
}
