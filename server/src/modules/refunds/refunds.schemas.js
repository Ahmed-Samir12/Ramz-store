import { z } from 'zod';
import { pgIdParam } from '../../shared/schemas.js';

export const refundIdParams = z.object({ refundId: pgIdParam }).strict();
export const ticketIdParams = z.object({ ticketId: pgIdParam }).strict();
