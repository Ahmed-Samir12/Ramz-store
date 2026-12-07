import { z } from 'zod';
import { ticketCode as publicCode } from '../../shared/schemas.js';

// Moyasar ids are UUID-shaped; z.guid accepts any 8-4-4-4-12 hex id.
const gatewayPaymentId = z.guid();

export const startBody = z.object({ publicCode }).strict();
export const gatewayIdBody = z
  .object({ publicCode, paymentId: z.uuid(), gatewayPaymentId })
  .strict();
export const statusBody = z.object({ publicCode, gatewayPaymentId }).strict();

// Moyasar's webhook. Loose on purpose: the payment inside `data` has many fields we never read.
export const webhookBody = z
  .object({
    id: z.string().min(1).max(100),
    type: z.string().min(1).max(60),
    secret_token: z.string().max(500),
    live: z.boolean().optional(),
    // optional: setup events such as `webhook_verification` carry no payment
    data: z
      .object({ id: z.string().min(1).max(100) })
      .loose()
      .optional(),
  })
  .loose();
