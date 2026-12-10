import { z } from 'zod';
import { multilineText, pgIdParam } from '../../shared/schemas.js';

export const refundIdParams = z.object({ refundId: pgIdParam }).strict();
export const ticketIdParams = z.object({ ticketId: pgIdParam }).strict();

// ADR-059: why the admin closes a refund by hand. Required, plain text, kept on the refund row (close_note): the next
// person must be able to see where the money went.
export const closeRefundBody = z.object({ note: multilineText(10, 500) }).strict();
