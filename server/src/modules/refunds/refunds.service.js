import { runInTransaction } from '../../database/prisma.js';
import { logger } from '../../shared/logger.js';
import * as gateway from '../payments/gateway.js';
import { setLockTimeout } from '../tickets/assignment.repository.js';
import * as tickets from '../tickets/tickets.repository.js';
import { MAX_ATTEMPTS, REFUNDS_PER_RUN, backoffMinutes, judge } from './refunds.policy.js';
import * as repo from './refunds.repository.js';

// T4.10 / ADR-008 / ADR-034. Pays out the rows of `refunds`. Three rules decide everything:
//  1. Moyasar has no idempotency key for refunds, so a refund is NEVER sent before the payment was fetched and
//     seen to be refundable. A timeout after the request is therefore safe: the next attempt fetches first and
//     finds the payment already refunded.
//  2. The refund is only ever sent for the amount in the row (what was actually charged, ADR-028), and only for
//     a Moyasar payment that really belongs to the same ticket.
//  3. A row that cannot be paid goes to FAILED with a code and an error log (the admin queue). Nothing is lost
//     silently and nothing is retried forever.

// A gateway call that failed becomes a short code. Never the response body: it can hold card details.
function gatewayErrorCode(err) {
  return (err.status ? `HTTP_${err.status}` : err.code || 'GATEWAY_ERROR').slice(0, 60);
}

// Runs a gateway call. A GatewayError becomes { code }, anything else is a bug and is thrown.
async function viaGateway(call) {
  try {
    return { value: await call() };
  } catch (err) {
    if (err instanceof gateway.GatewayError) return { code: gatewayErrorCode(err) };
    throw err;
  }
}

// ONE transaction that ends an attempt: lock the ticket, then the refund, and only continue if the refund is
// still PENDING and still ours: `attempts` is the number our claim got (review S6, ADR-042). Another instance may
// have finished it, or claimed it after our lease ran out. Returns false when there was nothing to do.
function finishRefund(refundId, attempts, work) {
  return runInTransaction(async (tx) => {
    await setLockTimeout(tx);
    const ticket = await repo.lockTicketOfRefund(refundId, tx);
    const current = await repo.lockRefund(refundId, tx);
    if (!ticket || current?.status !== 'PENDING' || current.attempts !== attempts) return false;
    await work(tx, ticket);
    return true;
  });
}

const refundData = (refund, extra = {}) => ({
  refundId: refund.id,
  paymentId: refund.paymentId,
  amountHalalas: refund.amountHalalas,
  ...extra,
});

// Money is back with the customer. A ticket that is in the refund chain (REFUND_PENDING or REFUND_FAILED) becomes
// REFUNDED and the customer is told. A duplicate charge or a late payment has no such ticket state: it only gets
// an event, and no "your booking was refunded" email.
async function succeed(refund, attempts) {
  const finished = await finishRefund(refund.id, attempts, async (tx, ticket) => {
    await repo.markSucceeded(refund.id, attempts, refund.gatewayId, tx);
    const data = refundData(refund);
    if (await tickets.markRefunded(tx, ticket.id, data)) {
      await repo.queueRefundedEmail(ticket, refund.amountHalalas, tx);
    } else {
      await repo.addEvent(ticket.id, 'refund_succeeded', data, tx);
    }
  });
  if (finished) logger.info({ event: 'refund_succeeded', refundId: refund.id }, 'refund paid out');
  return 'refunded';
}

// A human must look at it. The error log line is what an alert should watch (event: 'refund_failed').
async function giveUp(refund, attempts, code) {
  const finished = await finishRefund(refund.id, attempts, async (tx, ticket) => {
    await repo.markFailed(refund.id, attempts, code, tx);
    const data = refundData(refund, { code });
    if (!(await tickets.markRefundFailed(tx, ticket.id, data))) {
      await repo.addEvent(ticket.id, 'refund_failed', data, tx);
    }
  });
  if (finished) {
    logger.error(
      { event: 'refund_failed', refundId: refund.id, code },
      'refund could not be paid out: needs an admin',
    );
  }
  return 'failed';
}

async function retryLater(refund, attempts, code) {
  if (attempts >= MAX_ATTEMPTS) return giveUp(refund, attempts, code);
  await repo.scheduleRetry(refund.id, attempts, code, backoffMinutes(attempts));
  logger.warn(
    { event: 'refund_retry', refundId: refund.id, code, attempts },
    'refund will be retried',
  );
  return 'retry';
}

// One attempt for a refund that claimNext() just leased. Returns 'refunded' | 'retry' | 'failed' | 'skipped'.
// A gateway failure is handled here. A database error THROWS: the lease then makes the row due again later, and
// the fetch-first rule makes that retry safe even if Moyasar had already paid.
export async function attemptRefund(claim) {
  const refund = await repo.loadForAttempt(claim.id);
  if (!refund || refund.status !== 'PENDING') return 'skipped';

  // ADR-028: a row without a positive amount never reaches Moyasar.
  if (!Number.isSafeInteger(refund.amountHalalas) || refund.amountHalalas <= 0) {
    return giveUp(refund, claim.attempts, 'AMOUNT_MISSING');
  }
  if (!refund.gatewayId) return giveUp(refund, claim.attempts, 'NO_GATEWAY_ID');

  // Step 1: fetch. Never refund blind.
  const fetched = await viaGateway(() => gateway.getPayment(refund.gatewayId));
  if (fetched.code) return retryLater(refund, claim.attempts, fetched.code);
  const gp = fetched.value;
  if (!gp) return giveUp(refund, claim.attempts, 'GATEWAY_PAYMENT_NOT_FOUND');

  // The Moyasar payment must be one of THIS ticket's payments (its description carries our payment id).
  const owner = gp.paymentId ? await repo.ticketIdOfPayment(gp.paymentId) : null;
  if (owner !== refund.ticketId) return giveUp(refund, claim.attempts, 'GATEWAY_PAYMENT_MISMATCH');

  let verdict = judge(gp, refund.amountHalalas);

  // Step 2: ask for the refund only when step 1 says it is safe.
  if (verdict === 'refund') {
    // Review S6 (ADR-042): the fetch above may be old news if this worker stalled (GC pause, slow network) past its
    // lease: the next worker may have claimed the row and refunded already. Moyasar has no idempotency key for
    // refunds, so check, as late as possible, that the lease is still ours. What is left is the few milliseconds
    // between this check and the request; a second FULL refund is then refused by Moyasar.
    if (!(await repo.holdsLease(refund.id, claim.attempts))) {
      logger.warn(
        { event: 'refund_lease_lost', refundId: refund.id, attempts: claim.attempts },
        'refund lease ended before the refund request: left to the current attempt',
      );
      return 'skipped';
    }
    const refunded = await viaGateway(() =>
      gateway.refundPayment(refund.gatewayId, refund.amountHalalas),
    );
    // Includes a timeout: the money may or may not have moved. The next attempt fetches first and finds out.
    if (refunded.code) return retryLater(refund, claim.attempts, refunded.code);

    verdict = judge(refunded.value, refund.amountHalalas);
    if (verdict === 'refund') return retryLater(refund, claim.attempts, 'REFUND_NOT_CONFIRMED');
  }

  if (verdict === 'done') return succeed(refund, claim.attempts);
  return giveUp(refund, claim.attempts, verdict.stop);
}

// The job: end the rows whose attempts ran out, then work through the due refunds, a bounded number per run.
export async function runRefundWorker() {
  const counts = { refunded: 0, retry: 0, failed: 0, skipped: 0 };

  for (const { id, attempts } of await repo.listExhausted()) {
    try {
      const refund = await repo.loadForAttempt(id);
      if (refund) counts[await giveUp(refund, attempts, 'ATTEMPTS_EXHAUSTED')] += 1;
    } catch (err) {
      logger.error(
        { err, refundId: id, event: 'refund_attempt_error' },
        'could not close a refund',
      );
    }
  }

  for (let i = 0; i < REFUNDS_PER_RUN; i += 1) {
    const claim = await repo.claimNext();
    if (!claim) break;
    try {
      counts[await attemptRefund(claim)] += 1;
    } catch (err) {
      logger.error(
        { err, refundId: claim.id, event: 'refund_attempt_error' },
        'refund attempt failed; it is retried when its lease ends',
      );
    }
  }
  return counts;
}
