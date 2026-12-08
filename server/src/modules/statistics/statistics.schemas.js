import { z } from 'zod';
import {
  DEFAULT_PERIOD,
  EMPLOYEE_SORT_KEYS,
  GRANULARITIES,
  PERIOD_KEYS,
} from './statistics.policy.js';

// Every schema is `.strict()`: an unknown query key (for example `employeeId` or `branchId`) is a 400, never ignored.
// Employee statistics take NO identity from the request: the employee is always req.staff.id.

// A calendar date as the UI sends it. Checked for a real date (2026-02-30 is refused) in the refine below.
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'invalid_date' });
const realDate = (value) => {
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

// Admin: a preset period, or a custom from/to (both Riyadh calendar days, `to` inclusive). The 366-day cap and
// "not in the future" are checked by the service, against the database clock.
const adminPeriod = {
  period: z.enum(PERIOD_KEYS).optional(),
  from: isoDate.refine(realDate, { message: 'invalid_date' }).optional(),
  to: isoDate.refine(realDate, { message: 'invalid_date' }).optional(),
};

const periodRules = (query, ctx) => {
  const custom = query.from !== undefined || query.to !== undefined;
  if (custom && query.period !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['period'], message: 'period_or_range' });
  }
  if (custom && (query.from === undefined || query.to === undefined)) {
    ctx.addIssue({ code: 'custom', path: [query.from ? 'to' : 'from'], message: 'required' });
  }
  if (query.from && query.to && query.from > query.to) {
    ctx.addIssue({ code: 'custom', path: ['to'], message: 'before_from' });
  }
};

export const adminPeriodQuery = z.object(adminPeriod).strict().superRefine(periodRules);

export const adminTrendsQuery = z
  .object({ ...adminPeriod, granularity: z.enum(GRANULARITIES).default('day') })
  .strict()
  .superRefine(periodRules);

export const adminEmployeesQuery = z
  .object({
    ...adminPeriod,
    sort: z.enum(EMPLOYEE_SORT_KEYS).default('completed'),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()
  .superRefine(periodRules);

// Employee: presets only (7, 30 or 90 days).
export const staffPeriodQuery = z
  .object({ period: z.enum(PERIOD_KEYS).default(DEFAULT_PERIOD) })
  .strict();
