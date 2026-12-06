import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import {
  PAYMENT_GRACE_MINUTES,
  UNPAID_TTL_MINUTES,
} from '../../src/modules/booking/booking.policy.js';
import { expireUnpaidTickets } from '../../src/modules/booking/booking.service.js';
import * as payments from '../../src/modules/payments/payments.service.js';
import { idle } from '../../src/modules/tickets/assignment.trigger.js';
import {
  createCatalog,
  createPayment,
  createTicket,
  eventTypes,
  MIN,
  ticketRow,
} from '../helpers/fixtures.js';
import { resetDb } from '../helpers/db.js';

const gw = vi.hoisted(() => {
  class GatewayError extends Error {
    constructor(status, code = 'GATEWAY_ERROR') {
      super(`Moyasar request failed (${status})`);
      this.status = status;
      this.code = code;
    }
  }
  return { getPayment: vi.fn(), createIntent: vi.fn(), refundPayment: vi.fn(), GatewayError };
});
vi.mock('../../src/modules/payments/gateway.js', () => gw);

// B4 (review item, ADR-038): a payment that has a gateway id must never be failed, and its ticket never cancelled,
// without asking Moyasar first. Before the fix the expiry job cancelled the ticket 45 minutes after creation and
// failed the PENDING payment on its own, so a customer who finished 3-D Secure at minute 46 had paid for nothing:
// the ticket was cancelled, and reconciliation no longer looked at the FAILED payment (only the webhook could save it).
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ago = (minutes) => new Date(Date.now() - minutes * MIN);
const PAST_GRACE = UNPAID_TTL_MINUTES + PAYMENT_GRACE_MINUTES + 1; // 46
let ctx;

// An UNPAID ticket with ONE PENDING payment that already has its gateway id (the customer submitted a card).
async function inFlight(ageMinutes = PAST_GRACE) {
  const ticket = await createTicket(ctx, { status: 'UNPAID', createdAt: ago(ageMinutes) });
  const payment = await createPayment(ticket.id, {
    status: 'PENDING',
    paidAt: null,
    gatewayId: randomUUID(),
    createdAt: ago(ageMinutes),
  });
  return { ticket, payment };
}

// What Moyasar answers for the payment.
const moyasar = (payment, status = 'paid') => ({
  id: payment.gatewayId,
  status,
  amount: 500,
  currency: 'SAR',
  refundedHalalas: 0,
  paymentId: payment.id,
});

const paymentRow = (id) => prisma.payment.findUniqueOrThrow({ where: { id } });

integrationDescribe('expiry asks Moyasar before touching a payment it can see (B4)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await idle();
    await resetDb();
    ctx = await createCatalog();
  });

  it('a customer who paid at minute 46 gets the ticket PAID, not cancelled', async () => {
    const { ticket, payment } = await inFlight();
    gw.getPayment.mockResolvedValue(moyasar(payment, 'paid'));

    await expireUnpaidTickets();
    await idle();

    expect(gw.getPayment).toHaveBeenCalledWith(payment.gatewayId);
    expect((await ticketRow(ticket.id)).status).toBe('PAID_UNASSIGNED');
    expect((await paymentRow(payment.id)).status).toBe('PAID');
    expect(await eventTypes(ticket.id)).toEqual(['payment_confirmed']); // no ticket_expired
  });

  it('when Moyasar cannot be asked, the ticket and the payment are left exactly as they are', async () => {
    const { ticket, payment } = await inFlight();
    gw.getPayment.mockRejectedValue(new gw.GatewayError(0, 'GATEWAY_UNREACHABLE'));

    expect(await expireUnpaidTickets()).toBe(0);

    expect((await ticketRow(ticket.id)).status).toBe('UNPAID');
    expect((await paymentRow(payment.id)).status).toBe('PENDING');
    expect(await eventTypes(ticket.id)).toEqual([]);

    // The outage ends: the next run asks again and decides.
    gw.getPayment.mockResolvedValue(moyasar(payment, 'paid'));
    await expireUnpaidTickets();
    await idle();
    expect((await ticketRow(ticket.id)).status).toBe('PAID_UNASSIGNED');
  });

  it('a payment Moyasar still shows as initiated lets the ticket be cancelled, but the payment STAYS pending', async () => {
    const { ticket, payment } = await inFlight();
    gw.getPayment.mockResolvedValue(moyasar(payment, 'initiated'));

    expect(await expireUnpaidTickets()).toBe(1);

    expect((await ticketRow(ticket.id)).status).toBe('CANCELLED');
    // Not FAILED: reconciliation keeps checking it, so a late success is found and refunded even if its webhook is lost.
    expect((await paymentRow(payment.id)).status).toBe('PENDING');
  });

  it('a late success of such a payment is found by reconciliation and refunded (no webhook needed)', async () => {
    const { ticket, payment } = await inFlight();
    gw.getPayment.mockResolvedValue(moyasar(payment, 'initiated'));
    await expireUnpaidTickets();

    gw.getPayment.mockResolvedValue(moyasar(payment, 'paid')); // the customer finished 3-D Secure after all
    await payments.reconcilePendingPayments();

    expect((await ticketRow(ticket.id)).status).toBe('CANCELLED');
    const refund = await prisma.refund.findUniqueOrThrow({ where: { paymentId: payment.id } });
    expect(refund).toMatchObject({ status: 'PENDING', amountHalalas: 500 });
    expect(await eventTypes(ticket.id)).toEqual(['ticket_expired', 'payment_after_cancel']);
  });

  it('a payment Moyasar says failed is failed (by Moyasar) and the ticket is cancelled', async () => {
    const { ticket, payment } = await inFlight();
    gw.getPayment.mockResolvedValue(moyasar(payment, 'failed'));

    await expireUnpaidTickets();

    expect((await ticketRow(ticket.id)).status).toBe('CANCELLED');
    expect((await paymentRow(payment.id)).status).toBe('FAILED');
  });

  it('a payment Moyasar does not know cannot be paid: the ticket is cancelled', async () => {
    const { ticket } = await inFlight();
    gw.getPayment.mockResolvedValue(null);

    await expireUnpaidTickets();

    expect((await ticketRow(ticket.id)).status).toBe('CANCELLED');
  });

  it('every pending payment of the ticket is asked; one failed answer keeps the whole ticket', async () => {
    const { ticket, payment: first } = await inFlight();
    const second = await createPayment(ticket.id, {
      status: 'PENDING',
      paidAt: null,
      gatewayId: randomUUID(),
    });
    gw.getPayment.mockImplementation(async (id) => {
      if (id === first.gatewayId) return moyasar(first, 'initiated');
      throw new gw.GatewayError(503);
    });

    await expireUnpaidTickets();

    expect(gw.getPayment).toHaveBeenCalledTimes(2);
    expect((await ticketRow(ticket.id)).status).toBe('UNPAID'); // the second could not be asked
    expect((await paymentRow(second.id)).status).toBe('PENDING');
  });

  it('money Moyasar took that settle cannot match keeps the ticket (no cancel without a refund path)', async () => {
    const { ticket, payment } = await inFlight();
    // Metadata that points at no local payment: settle answers 'unknown'.
    gw.getPayment.mockResolvedValue({ ...moyasar(payment, 'paid'), paymentId: randomUUID() });

    expect(await expireUnpaidTickets()).toBe(0);

    expect((await ticketRow(ticket.id)).status).toBe('UNPAID');
    expect((await paymentRow(payment.id)).status).toBe('PENDING');
    expect(await eventTypes(ticket.id)).toEqual([]);
  });

  it('inside the grace period nothing is asked and nothing is touched', async () => {
    const { ticket, payment } = await inFlight(UNPAID_TTL_MINUTES + 5);

    expect(await expireUnpaidTickets()).toBe(0);

    expect(gw.getPayment).not.toHaveBeenCalled();
    expect((await ticketRow(ticket.id)).status).toBe('UNPAID');
    expect((await paymentRow(payment.id)).status).toBe('PENDING');
  });

  it('a payment that never reached Moyasar (no gateway id) is still failed with the ticket, no call made', async () => {
    const ticket = await createTicket(ctx, {
      status: 'UNPAID',
      createdAt: ago(UNPAID_TTL_MINUTES + 1),
    });
    const payment = await createPayment(ticket.id, {
      status: 'PENDING',
      paidAt: null,
      gatewayId: null,
    });

    expect(await expireUnpaidTickets()).toBe(1);

    expect(gw.getPayment).not.toHaveBeenCalled();
    expect((await ticketRow(ticket.id)).status).toBe('CANCELLED');
    expect((await paymentRow(payment.id)).status).toBe('FAILED');
  });
});
