import { z } from 'zod';
import { multilineText, pgIdParam, plainText, slugParam } from '../../shared/schemas.js';
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  NAME_MAX,
  NAME_MIN,
  REJECT_REASON_MAX,
  REQUESTED_NAME_MAX,
  REQUESTED_NAME_MIN,
} from './service-requests.policy.js';

// POST /api/v1/service-requests (public, ADR-066).
// `.strict()`: a body that carries a status, a source, a price, a service id, an admin id, an email, a branch or a file
// is refused with 400, never silently ignored. The category is named by its public slug (the public catalog has no ids)
// and checked against the ACTIVE catalog on the server. The phone is normalized on the server (shared/phone.js); here
// it is only bounded. `website` is the honeypot, as on the booking and review forms.
export const submitBody = z
  .object({
    categorySlug: slugParam,
    fullName: plainText(NAME_MIN, NAME_MAX),
    phone: z.string().trim().min(1).max(32),
    requestedName: plainText(REQUESTED_NAME_MIN, REQUESTED_NAME_MAX),
    description: multilineText(DESCRIPTION_MIN, DESCRIPTION_MAX),
    website: z.string().max(200).optional().default(''),
  })
  .strict();

export const requestIdParams = z.object({ requestId: pgIdParam }).strict();

const STATUSES = ['PENDING', 'IN_REVIEW', 'SERVICE_CREATED', 'REJECTED'];

// GET /api/v1/admin/service-requests?status=PENDING&categoryId=3. No status = every status.
export const adminListQuery = z
  .object({
    status: z.enum(STATUSES).optional(),
    categoryId: pgIdParam.optional(),
  })
  .strict();

// POST /api/v1/admin/service-requests/:requestId/reject. The reason is optional and internal (never sent to the
// customer by the system). An empty string means no reason.
export const rejectBody = z
  .object({
    reason: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      multilineText(1, REJECT_REASON_MAX).optional(),
    ),
  })
  .strict()
  .default({}); // no body at all = no reason

// Actions without input: the actor and the time come from the server. No body, or an empty object; anything else
// (a status, a date, an admin id) is a 400.
export const emptyBody = z.object({}).strict().optional();
