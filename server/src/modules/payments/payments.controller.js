import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from '../../config.js';
import { AppError, UnauthorizedError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { recordEvent } from '../monitoring/signals.js';
import * as payments from './payments.service.js';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The payment endpoints serve only codes this browser booked (booking.controller keeps the last five in the session).
function ownCode(req) {
  const { publicCode } = req.validated.body;
  const mine = Array.isArray(req.session?.bookings) && req.session.bookings.includes(publicCode);
  if (!mine)
    throw new AppError('Ticket not found', { status: 404, code: 'TICKET_NOT_FOUND', expose: true });
  return publicCode;
}

// POST /api/v1/payments/start  { publicCode }
export async function start(req, res) {
  res.json(await payments.startPayment(ownCode(req)));
}

// POST /api/v1/payments/gateway-id  { publicCode, paymentId, gatewayPaymentId }  (the form's on_completed)
export async function recordGatewayId(req, res) {
  const { paymentId, gatewayPaymentId } = req.validated.body;
  await payments.recordGatewayPayment(ownCode(req), paymentId, gatewayPaymentId);
  res.status(204).end();
}

// POST /api/v1/payments/status  { publicCode, gatewayPaymentId }  (the return page; ?status= from Moyasar is ignored)
export async function status(req, res) {
  res.json(await payments.paymentStatus(ownCode(req), req.validated.body.gatewayPaymentId));
}

// Constant time, also for different lengths (both sides are hashed first).
export function tokensMatch(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

// POST /webhooks/moyasar
export async function moyasarWebhook(req, res) {
  const body = req.validated.body;

  if (!config.moyasar.enabled || !tokensMatch(body.secret_token, config.moyasar.webhookSecret)) {
    logger.warn({ event: 'webhook_bad_token' }, 'moyasar webhook refused');
    recordEvent('webhook_rejected'); // alert rule webhook_rejected (T8.3)
    throw new UnauthorizedError();
  }
  // A test event at a live server (or the reverse) is answered and ignored.
  if (typeof body.live === 'boolean' && body.live !== config.moyasar.live) {
    logger.warn({ event: 'webhook_wrong_mode' }, 'moyasar webhook from the other mode ignored');
    return res.json({ received: true });
  }
  if (body.type.startsWith('payment_') && body.data?.id) {
    if (!GUID.test(body.data.id)) {
      // Not a Moyasar payment id: answer 200 so it is not retried, and never use it in a URL or a query.
      logger.warn(
        { event: 'webhook_bad_payment_id' },
        'moyasar webhook with a malformed payment id ignored',
      );
      return res.json({ received: true });
    }
    await payments.handleWebhook({
      eventId: body.id,
      type: body.type,
      gatewayPaymentId: body.data.id,
    });
  }
  res.json({ received: true }); // 2xx only after the transaction committed; any error -> 500 -> Moyasar retries
}

// POST /api/v1/payments/intent  { publicCode }  -> { paymentId, intentId, clientSecret }
// The client_secret is a credential for ONE payment of the server-set amount. Never log it (logger redacts it).
export async function intent(req, res) {
  res.json(await payments.createPaymentIntent(ownCode(req)));
}
