import { z } from 'zod';
import { pgId, pgIdParam, plainText } from '../../shared/schemas.js';
import { NOTE_MAX_LENGTH, REASON_CODES } from './admin-tickets.policy.js';
import { REPORT_DEFAULT_DAYS, REPORT_MAX_DAYS } from './notification.policy.js';

export const ticketIdParams = z.object({ ticketId: pgIdParam }).strict();

// A calendar date as the UI sends it, refused when it is not a real day (2026-02-30).
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'invalid_date' })
  .refine(
    (value) => {
      const d = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
    },
    { message: 'invalid_date' },
  );

// GET /admin/reports/notifications?days=30 (T5.3), or ?from=YYYY-MM-DD&to=YYYY-MM-DD (ADR-062: Riyadh calendar days,
// `to` inclusive). Never both; from and to only together; from <= to. "Not in the future" and the 90-day cap are checked
// by the service against the database clock. Unknown query parameters are refused.
// Output: { days } or { from, to }.
export const notificationReportQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(REPORT_MAX_DAYS).optional(),
    from: calendarDate.optional(),
    to: calendarDate.optional(),
  })
  .strict()
  .superRefine((query, ctx) => {
    const custom = query.from !== undefined || query.to !== undefined;
    if (custom && query.days !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['days'], message: 'days_or_range' });
    }
    if (custom && (query.from === undefined || query.to === undefined)) {
      ctx.addIssue({ code: 'custom', path: [query.from ? 'to' : 'from'], message: 'required' });
    }
    if (query.from && query.to && query.from > query.to) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'before_from' });
    }
  })
  .transform((query) =>
    query.from && query.to
      ? { from: query.from, to: query.to }
      : { days: query.days ?? REPORT_DEFAULT_DAYS },
  );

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
