import { z } from 'zod';
import { pgIdParam } from '../../shared/schemas.js';

export const EMAIL_PROBLEMS_MAX = 200;

export const emailProblemsQuery = z
  .object({ limit: z.coerce.number().int().min(1).max(EMAIL_PROBLEMS_MAX).default(50) })
  .strict();

export const ticketIdParams = z.object({ ticketId: pgIdParam }).strict();
