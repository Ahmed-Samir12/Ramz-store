// Payments (M3, ADR-006, ADR-027). Moyasar's API is the only source of truth: a query string, a form callback or a
// webhook body never decides anything by itself. Every path (return page, webhook, reconciliation) ends in settle(),
// which is idempotent: whichever comes first wins, the others change nothing.
import { config } from '../../config.js';
import { runInTransaction } from '../../database/prisma.js';
import { AppError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { UNPAID_TTL_MINUTES } from '../booking/booking.policy.js';
import * as gateway from './gateway.js';
import * as repo from './payments.repository.js';
import {
  PAYMENT_START_CUTOFF_MINUTES,
  RECONCILE_AFTER_MINUTES,
  RECONCILE_BATCH,
  REUSE_PENDING_MINUTES,
} from './payments.policy.js';

const fail = (status, code) => new AppError(code, { status, code, expose: true });
const notFound = () => fail(404, 'TICKET_NOT_FOUND'); // same answer as /track: no hint which part was wrong
const iso = (ms) => new Date(ms).toISOString();

function gatewayUnavailable(err) {
  if (err instanceof gateway.GatewayError) return fail(503, 'PAYMENT_GATEWAY_UNAVAILABLE');
  return err;
}

// ---- T3.2: start a payment ---------------------------------------------------------------------------------------

export async function startPayment(publicCode) {
  if (!config.moyasar.enabled) throw fail(503, 'PAYMENTS_UNAVAILABLE');

  return runInTransaction(async (tx) => {
    const ticket = await repo.lockTicketByCode(publicCode, PAYMENT_START_CUTOFF_MINUTES, tx);
    if (!ticket) throw notFound();
    if (ticket.status === 'CANCELLED') throw fail(409, 'TICKET_EXPIRED');
    if (ticket.status !== 'UNPAID') throw fail(409, 'TICKET_ALREADY_PAID');
    if (ticket.pastCutoff) throw fail(409, 'TICKET_EXPIRED');
    if (!ticket.branchActive) throw fail(409, 'TICKET_NOT_PAYABLE');

    const payment =
      (await repo.findReusablePayment(ticket.id, REUSE_PENDING_MINUTES, tx)) ??
      (await repo.createPayment(ticket.id, ticket.priceHalalas, tx));

    return {
      paymentId: payment.id,
      form: {
        publishableKey: config.moyasar.publishableKey, // the publishable key only: never the secret
        amountHalalas: ticket.priceHalalas,
        currency: 'SAR',
        description: `طلب ${ticket.publicCode}`,
        callbackUrl: `${config.baseUrl}/pay/${ticket.publicCode}/return`,
        metadata: { payment_id: payment.id }, // our id, nothing personal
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

// ---- the form's on_completed: remember which gateway payment belongs to our payment -------------------------------

export async function recordGatewayPayment(publicCode, paymentId, gatewayPaymentId) {
  const local = await repo.findPaymentOfTicket(paymentId, publicCode);
  if (!local) throw notFound();
  if (local.gatewayId) return;

  // Never store an id the browser made up: it must be a real Moyasar payment that carries our payment id.
  const gp = await gateway.getPayment(gatewayPaymentId).catch((err) => {
    throw gatewayUnavailable(err);
  });
  if (!gp || gp.paymentId !== paymentId) throw notFound();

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
      const gp = row.gatewayId
        ? await gateway.getPayment(row.gatewayId)
        : await gateway.findPaymentByLocalId(row.id);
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

export async function settle(gp, event = null) {
  return runInTransaction(async (tx) => {
    // The event row is inside the transaction: if settling fails, the row rolls back and Moyasar's retry is processed.
    if (event && !(await repo.recordWebhookEvent(event.id, event.type, tx))) return 'duplicate';

    const ref = gp.paymentId ? await repo.findPaymentTicketId(gp.paymentId, tx) : null;
    if (!ref) {
      logger.warn(
        { event: 'payment_without_local_row' },
        'gateway payment has no matching local payment',
      );
      return 'unknown';
    }

    const ticket = await repo.lockTicketById(ref.ticketId, tx);
    const payment = await repo.lockPayment(ref.id, tx);

    // A second gateway payment against the same local payment.
    if (payment.gatewayId && payment.gatewayId !== gp.id) {
      if (gp.status !== 'paid') return 'pending';
      const extra = await repo.createExtraPayment(ticket.id, gp.id, gp.amount, tx);
      await refundAndRecord(tx, ticket, extra.id, 'payment_duplicate');
      return ticket.status === 'UNPAID' ? 'pending' : 'refund';
    }

    switch (gp.status) {
      case 'paid':
        return settlePaid(tx, ticket, payment, gp);
      case 'failed':
      case 'voided':
        if (payment.status === 'PAID') return 'paid';
        await attachGatewayId(tx, payment, gp.id, () =>
          repo.markPaymentFailed(payment.id, gp.id, tx),
        );
        return 'failed';
      default: // initiated, authorized, verified ...: not finished yet
        if (!payment.gatewayId)
          await attachGatewayId(tx, payment, gp.id, () => repo.setGatewayId(payment.id, gp.id, tx));
        return payment.status === 'PAID' ? 'paid' : 'pending';
    }
  });
}

async function settlePaid(tx, ticket, payment, gp) {
  if (payment.status === 'PAID') return ticket.status === 'CANCELLED' ? 'refund' : 'paid'; // already done

  const amountOk =
    gp.amount === payment.amountHalalas &&
    gp.currency === 'SAR' &&
    payment.amountHalalas === ticket.priceHalalas;
  const ticketAlreadyPaid = await repo.hasPaidPayment(ticket.id, tx);

  // The normal case: the money pays the ticket.
  if (ticket.status === 'UNPAID' && amountOk && !ticketAlreadyPaid) {
    await repo.markPaymentPaid(payment.id, gp.id, tx);
    if ((await repo.markTicketPaid(ticket.id, tx)) !== 1)
      throw new Error('ticket changed while locked');
    await repo.addEvent(
      ticket.id,
      'payment_confirmed',
      { paymentId: payment.id, amountHalalas: gp.amount },
      tx,
    );
    await repo.queueBookingConfirmation(ticket, tx);
    // M4 (T3.4 step 5): after commit, call assignPendingForBranch. The sweeper (T4.5) covers a missed call.
    return 'paid';
  }

  // Money arrived but cannot pay this ticket: wrong amount, or the ticket was cancelled. Keep it as the ticket's
  // payment (no other PAID exists) and refund it.
  if (!ticketAlreadyPaid && (ticket.status === 'UNPAID' || ticket.status === 'CANCELLED')) {
    const type = ticket.status === 'UNPAID' ? 'payment_mismatch' : 'payment_after_cancel';
    await repo.markPaymentPaid(payment.id, gp.id, tx);
    if (ticket.status === 'UNPAID') await repo.cancelTicket(ticket.id, tx);
    await refundAndRecord(tx, ticket, payment.id, type);
    return 'refund';
  }

  // The ticket is already paid by another payment: this one is a duplicate charge.
  await repo.markPaymentFailed(payment.id, gp.id, tx);
  await refundAndRecord(tx, ticket, payment.id, 'payment_duplicate');
  return ticket.status === 'CANCELLED' ? 'refund' : 'paid';
}

async function refundAndRecord(tx, ticket, paymentId, type) {
  await repo.requestRefund(paymentId, tx);
  await repo.addEvent(ticket.id, type, { paymentId }, tx);
  logger.error(
    { event: type, paymentId },
    'money received that cannot pay the ticket: refund queued',
  );
}

// gateway_id is unique: never let a second row claim an id that an extra-payment row already holds.
async function attachGatewayId(tx, payment, gatewayId, write) {
  const owner = await repo.findPaymentByGatewayId(gatewayId, tx);
  if (!owner || owner.id === payment.id) await write();
}
