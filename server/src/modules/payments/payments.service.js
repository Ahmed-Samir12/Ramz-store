// Payments (M3, ADR-006, ADR-027, ADR-028). Moyasar's API is the only source of truth: a query string, a form
// callback or a webhook body never decides anything by itself. Every path (return page, webhook, reconciliation)
// ends in settle(), which is idempotent: whichever comes first wins, the others change nothing.
import { config } from '../../config.js';
import { runInTransaction } from '../../database/prisma.js';
import { AppError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { UNPAID_TTL_MINUTES } from '../booking/booking.policy.js';
import * as gateway from './gateway.js';
import * as repo from './payments.repository.js';
import {
  MAX_PAYMENT_ATTEMPTS_PER_TICKET,
  PAYMENT_START_CUTOFF_MINUTES,
  RECONCILE_AFTER_MINUTES,
  RECONCILE_BATCH,
  SUPPORTED_CARD_NETWORKS,
  describePayment,
} from './payments.policy.js';
import * as tickets from '../tickets/tickets.repository.js';
import { requestAssignment } from '../tickets/assignment.trigger.js';

const fail = (status, code) => new AppError(code, { status, code, expose: true });
const notFound = () => fail(404, 'TICKET_NOT_FOUND'); // same answer as /track: no hint which part was wrong
const iso = (ms) => new Date(ms).toISOString();

function gatewayUnavailable(err) {
  if (err instanceof gateway.GatewayError) return fail(503, 'PAYMENT_GATEWAY_UNAVAILABLE');
  return err;
}

function assertPayable(ticket) {
  if (!ticket) throw notFound();
  if (ticket.status === 'CANCELLED') throw fail(409, 'TICKET_EXPIRED');
  if (ticket.status !== 'UNPAID') throw fail(409, 'TICKET_ALREADY_PAID');
  if (ticket.pastCutoff) throw fail(409, 'TICKET_EXPIRED');
  if (!ticket.branchActive) throw fail(409, 'TICKET_NOT_PAYABLE');
}

// ---- T3.2: the pay page (a READ: no payment row, no call to Moyasar) ----------------------------------------------

export async function startPayment(publicCode) {
  if (!config.moyasar.enabled) throw fail(503, 'PAYMENTS_UNAVAILABLE');

  return runInTransaction(async (tx) => {
    const ticket = await repo.lockTicketByCode(publicCode, PAYMENT_START_CUTOFF_MINUTES, tx);
    assertPayable(ticket);

    return {
      form: {
        publishableKey: config.moyasar.publishableKey, // the publishable key only: never the secret
        amountHalalas: ticket.priceHalalas, // display only: the intent locks the real amount
        currency: 'SAR',
        callbackUrl: `${config.baseUrl}/pay/${ticket.publicCode}/return`,
        // ADR-064: what the form may offer, decided by the server's configuration (never by the browser). Every
        // method still fulfils the SAME server-made intent, so the method cannot change amount, currency or
        // description, and every outcome goes through settle().
        methods: config.moyasar.methods,
        supportedNetworks: SUPPORTED_CARD_NETWORKS,
        applePay: config.moyasar.methods.includes('applepay')
          ? { label: config.moyasar.applePayLabel, country: 'SA' }
          : null,
      },
      ticket: {
        publicCode: ticket.publicCode,
        serviceName: ticket.serviceName,
        branchName: ticket.branchName,
        totalHalalas: ticket.priceHalalas,
        expiresAt: iso(new Date(ticket.createdAt).getTime() + UNPAID_TTL_MINUTES * 60_000),
      },
    };
  });
}

// ---- ADR-030: one payment intent per click on "pay" ---------------------------------------------------------------
// The price comes from the DATABASE. Moyasar then refuses any other amount for this intent, so the browser cannot
// pay a different sum. The network call is outside any transaction (no lock is held while Moyasar is slow).

export async function createPaymentIntent(publicCode) {
  if (!config.moyasar.enabled) throw fail(503, 'PAYMENTS_UNAVAILABLE');

  const attempt = await runInTransaction(async (tx) => {
    const ticket = await repo.lockTicketByCode(publicCode, PAYMENT_START_CUTOFF_MINUTES, tx);
    assertPayable(ticket);
    if ((await repo.countAttempts(ticket.id, tx)) >= MAX_PAYMENT_ATTEMPTS_PER_TICKET) {
      throw fail(429, 'TOO_MANY_PAYMENT_ATTEMPTS');
    }
    const payment = await repo.createPayment(ticket.id, ticket.priceHalalas, tx);
    return {
      paymentId: payment.id,
      amountHalalas: ticket.priceHalalas,
      publicCode: ticket.publicCode,
    };
  });

  try {
    const intent = await gateway.createIntent({
      amountHalalas: attempt.amountHalalas,
      currency: 'SAR',
      description: describePayment(attempt.publicCode, attempt.paymentId),
      callbackUrl: `${config.baseUrl}/pay/${attempt.publicCode}/return`,
    });
    await repo.setIntentId(attempt.paymentId, intent.id);
    return { paymentId: attempt.paymentId, intentId: intent.id, clientSecret: intent.clientSecret };
  } catch (err) {
    await repo.failUnusedPayment(attempt.paymentId).catch(() => {});
    throw gatewayUnavailable(err);
  }
}

// ---- the form's on_completed: remember which gateway payment belongs to our payment -------------------------------

export async function recordGatewayPayment(publicCode, paymentId, gatewayPaymentId) {
  const local = await repo.findPaymentOfTicket(paymentId, publicCode);
  if (!local) throw notFound();
  if (local.gatewayId) return; // a later attempt is handled by settle() (one row per attempt, ADR-028)

  // Never store an id the browser made up: it must be a real Moyasar payment that carries our payment id.
  const gp = await gateway.getPayment(gatewayPaymentId).catch((err) => {
    throw gatewayUnavailable(err);
  });
  if (!gp || gp.paymentId !== paymentId.toLowerCase()) throw notFound();

  await runInTransaction(async (tx) => {
    if (!(await repo.findPaymentByGatewayId(gp.id, tx)))
      await repo.setGatewayId(paymentId, gp.id, tx);
  });
}

// ---- the return page ----------------------------------------------------------------------------------------------

export async function paymentStatus(publicCode, gatewayPaymentId) {
  let gp;
  try {
    gp = await gateway.getPayment(gatewayPaymentId);
  } catch (err) {
    throw gatewayUnavailable(err);
  }
  if (!gp?.paymentId || !(await repo.findPaymentOfTicket(gp.paymentId, publicCode)))
    throw notFound();

  const outcome = await settle(gp);
  return { status: outcome === 'unknown' ? 'pending' : outcome, publicCode };
}

// ---- T3.3: the webhook --------------------------------------------------------------------------------------------

export async function handleWebhook({ eventId, type, gatewayPaymentId }) {
  // Re-fetch: the webhook body is only a hint (ADR-006). A GatewayError becomes a 500, so Moyasar retries.
  const gp = await gateway.getPayment(gatewayPaymentId);
  if (!gp) {
    logger.warn(
      { event: 'webhook_unknown_payment' },
      'webhook for a payment Moyasar does not know',
    );
    return;
  }
  await settle(gp, { id: eventId, type });
}

// ---- T3.5: reconciliation -----------------------------------------------------------------------------------------

export async function reconcilePendingPayments() {
  const rows = await repo.listPaymentsToReconcile({
    olderThanMinutes: RECONCILE_AFTER_MINUTES,
    limit: RECONCILE_BATCH,
  });
  let settled = 0;
  for (const row of rows) {
    try {
      const gp = await gateway.getPayment(row.gatewayId); // listPaymentsToReconcile only returns rows with a gateway id
      if (gp && (await settle(gp)) !== 'pending') settled += 1;
    } catch (err) {
      logger.warn({ code: err?.code, paymentId: row.id }, 'reconcile: could not check a payment');
    }
  }
  if (settled > 0) logger.info({ settled }, 'payments reconciled');
  return settled;
}

// ---- settle: T3.4 and T3.6 ----------------------------------------------------------------------------------------
// Outcome: 'paid' | 'pending' | 'failed' | 'refund' (money taken but it cannot pay the ticket) | 'unknown' | 'duplicate'.
//
// ADR-028: the Moyasar form can make several gateway payments for one local payment (retry after a decline or an
// abandoned 3-D Secure). Each gateway payment id gets its own local row, and each is settled on its own. Only money
// that cannot pay the ticket (already paid, cancelled, wrong amount) becomes a refund.

export async function settle(gp, event = null) {
  const after = { assignBranchId: null }; // set inside the transaction, used only after it COMMITS
  const outcome = await runInTransaction((tx) => settleInTx(tx, gp, event, after));
  // T3.4 step 5. NOT awaited (review S8, ADR-042): during a burst a pass can wait up to 5 s on the branch lock, and the
  // webhook and the customer's return page must not wait for it. requestAssignment never rejects, merges requests per
  // branch, and shutdown waits for it (B3). Every path (return page, webhook, reconciliation) goes through settle, so
  // all of them trigger it. Tests wait with idle() from assignment.trigger.js.
  if (after.assignBranchId !== null) void requestAssignment(after.assignBranchId);
  return outcome;
}

async function settleInTx(tx, gp, event, after) {
  // The event row is an AUDIT record only. Replays are harmless because every step below is conditional, and a
  // retry must never be skipped: the first delivery may have seen the payment still `initiated` (ADR-030).
  if (event) await repo.recordWebhookEvent(event.id, event.type, tx);

  const ref = gp.paymentId ? await repo.findPaymentTicketId(gp.paymentId, tx) : null;
  if (!ref) {
    logger.warn(
      { event: 'payment_without_local_row' },
      'gateway payment has no matching local payment',
    );
    return 'unknown';
  }

  // Lock order: ticket first, then payment(s).
  const ticket = await repo.lockTicketById(ref.ticketId, tx);
  if (!ticket) return 'unknown';

  // A paid ticket nobody has taken yet: always ask for assignment after this commit. It repairs a trigger that was
  // skipped because another settle held the ticket lock (SKIP LOCKED) and costs nothing when it is already assigned.

  if (ticket.status === 'PAID_UNASSIGNED') after.assignBranchId = ticket.branchId;
  let payment = await repo.lockPayment(ref.id, tx);
  if (!payment) return 'unknown';

  // Find the local row of THIS gateway attempt. The ticket lock already serialises every settle of this ticket,
  // so locking a second payment row here cannot deadlock.
  const known = await repo.findPaymentByGatewayId(gp.id, tx);
  if (known && known.id !== payment.id) {
    payment = await repo.lockPayment(known.id, tx);
  } else if (payment.gatewayId && payment.gatewayId !== gp.id) {
    const attempt = await repo.createAttemptPayment(ticket.id, gp.id, payment.amountHalalas, tx);
    payment = attempt ? await repo.lockPayment(attempt.id, tx) : null;
  }
  if (!payment) return 'unknown';

  switch (gp.status) {
    case 'paid':
      return settlePaid(tx, ticket, payment, gp, after);
    case 'failed':
    case 'voided':
      if (payment.status === 'PAID') return 'paid';
      await attachGatewayId(tx, payment, gp.id, () =>
        repo.markPaymentFailed(payment.id, gp.id, tx),
      );
      // This attempt failed, but another attempt may already have paid the ticket.
      return (await repo.hasPaidPayment(ticket.id, tx)) ? 'paid' : 'failed';
    default: // initiated, authorized, verified ...: not finished yet
      if (!payment.gatewayId)
        await attachGatewayId(tx, payment, gp.id, () => repo.setGatewayId(payment.id, gp.id, tx));
      return payment.status === 'PAID' ? 'paid' : 'pending';
  }
}

async function settlePaid(tx, ticket, payment, gp, after) {
  if (payment.status === 'PAID') return ticket.status === 'CANCELLED' ? 'refund' : 'paid'; // already done

  const amountOk =
    gp.amount === payment.amountHalalas &&
    gp.currency === 'SAR' &&
    payment.amountHalalas === ticket.priceHalalas;
  const ticketAlreadyPaid = await repo.hasPaidPayment(ticket.id, tx);

  // The normal case: the money pays the ticket.
  if (ticket.status === 'UNPAID' && amountOk && !ticketAlreadyPaid) {
    await repo.markPaymentPaid(payment.id, gp.id, tx);
    const moved = await tickets.markPaid(tx, ticket.id, {
      paymentId: payment.id,
      amountHalalas: gp.amount,
    });
    if (!moved) throw new Error('ticket changed while locked');
    await repo.failOtherPendingPayments(ticket.id, payment.id, tx);
    await repo.queueBookingConfirmation(ticket, tx);
    after.assignBranchId = ticket.branchId; // assignment runs after COMMIT (see settle)
    return 'paid';
  }

  // Money arrived but cannot pay this ticket: wrong amount, or the ticket was cancelled. Keep it as the ticket's
  // payment (no other PAID exists) and refund what was actually charged.
  if (!ticketAlreadyPaid && (ticket.status === 'UNPAID' || ticket.status === 'CANCELLED')) {
    const type = ticket.status === 'UNPAID' ? 'payment_mismatch' : 'payment_after_cancel';
    await repo.markPaymentPaid(payment.id, gp.id, tx);
    if (ticket.status === 'UNPAID') {
      await tickets.cancel(tx, ticket.id, { reason: 'payment_mismatch', amountHalalas: gp.amount });
    }
    await refundAndRecord(tx, ticket, payment.id, type, gp.amount);
    return 'refund';
  }

  // The ticket is already paid by another payment: this one is a duplicate charge.
  await repo.markPaymentFailed(payment.id, gp.id, tx);
  await refundAndRecord(tx, ticket, payment.id, 'payment_duplicate', gp.amount);
  return ticket.status === 'CANCELLED' ? 'refund' : 'paid';
}

// ADR-028: the refund row and the event both carry the amount that was actually charged.
async function refundAndRecord(tx, ticket, paymentId, type, amountHalalas) {
  await repo.requestRefund(paymentId, amountHalalas, tx);
  await repo.addEvent(ticket.id, type, { paymentId, amountHalalas }, tx);
  logger.error(
    { event: type, paymentId },
    'money received that cannot pay the ticket: refund queued',
  );
}

// gateway_id is unique: never let a second row claim an id that another row already holds.
async function attachGatewayId(tx, payment, gatewayId, write) {
  const owner = await repo.findPaymentByGatewayId(gatewayId, tx);
  if (!owner || owner.id === payment.id) await write();
}
