import { config } from '../../config.js';
import { AppError, UnauthorizedError } from '../../shared/errors.js';
import { logger } from '../../shared/logger.js';
import { resendEvent, verifySignature } from './resend.webhook.js';
import * as suppression from './suppression.service.js';

// POST /webhooks/resend   (T5.5, ADR-041) raw body: the signature covers the exact bytes.
export async function resendWebhook(req, res) {
  const secret = config.email.webhookSecret;
  const verdict = secret
    ? verifySignature({
        id: req.get('svix-id'),
        timestamp: req.get('svix-timestamp'),
        signature: req.get('svix-signature'),
        rawBody: req.body,
        secret,
        nowSeconds: Math.floor(Date.now() / 1000),
      })
    : 'not_configured';
  if (verdict !== 'ok') {
    logger.warn({ event: 'resend_webhook_refused', reason: verdict }, 'resend webhook refused');
    throw new UnauthorizedError();
  }

  let parsed;
  try {
    parsed = resendEvent.safeParse(JSON.parse(req.body.toString('utf8')));
  } catch {
    parsed = { success: false };
  }
  if (!parsed.success) {
    // Signed by Resend but not a shape we know: answer 400 (Svix retries, and the log shows it), never echo it.
    logger.warn({ event: 'resend_webhook_bad_body' }, 'resend webhook body not understood');
    throw new AppError('Bad webhook body', { status: 400, code: 'VALIDATION_ERROR', expose: true });
  }

  const outcome = await suppression.handleResendEvent({
    eventId: req.get('svix-id'),
    event: parsed.data,
  });
  logger.info(
    { event: 'resend_webhook', type: parsed.data.type, outcome },
    'resend webhook handled',
  );
  res.json({ received: true }); // 2xx only after the transaction committed
}

// GET /api/v1/admin/email-problems?limit=50   (masked addresses)
export async function emailProblems(req, res) {
  res.json(await suppression.listEmailProblems(req.validated.query.limit));
}

// GET /api/v1/admin/tickets/:ticketId/email   (full address of a suppressed ticket; audited)
export async function revealEmail(req, res) {
  res.json(await suppression.revealEmail(req.staff.id, req.validated.params.ticketId));
}
