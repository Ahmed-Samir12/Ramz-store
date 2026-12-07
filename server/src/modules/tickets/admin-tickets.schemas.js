import { z } from 'zod';
import { pgId, pgIdParam, plainText } from '../../shared/schemas.js';
import { NOTE_MAX_LENGTH, REASON_CODES } from './admin-tickets.policy.js';
import { REPORT_DEFAULT_DAYS, REPORT_MAX_DAYS } from './notification.policy.js';

export const ticketIdParams = z.object({ ticketId: pgIdParam }).strict();

// GET /admin/reports/notifications?days=30 (T5.3). Unknown query parameters are refused.
export const notificationReportQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(REPORT_MAX_DAYS).default(REPORT_DEFAULT_DAYS),
  })
  .strict();

// `.strict()`: a body with a `status`, `dueAt` or `branchId` is rejected, not ignored. `fromEmployeeId` is the owner the
// admin SAW: if someone else moved the ticket meanwhile, the request is refused (one winner, ADR-037).
export const reassignBody = z
  .object({
    employeeId: pgId,
    fromEmployeeId: pgId,
    reasonCode: z.enum(REASON_CODES),
    note: plainText(1, NOTE_MAX_LENGTH).optional(),
  })
  .strict()
  .refine((body) => body.reasonCode !== 'OTHER' || body.note !== undefined, {
    path: ['note'],
    message: 'required',
  });
