import { z } from 'zod';
import { plainText } from '../../shared/schemas.js';
import { PASSWORD_MAX_LENGTH } from '../../shared/password.js';
import { EMAIL_CHANGE_TOKEN } from '../notifications/email.templates.js';

// PATCH /api/v1/me (T7.5, ADR-046). `.strict()`: role, branchId, active, maxOpenTickets, mustChangePassword, password,
// passwordHash or an `id` are REFUSED with a 400, not ignored. There is no target id: the account is always the
// session's. The password is never changed here: POST /api/v1/staff/change-password is the only way.
// The email is trimmed and lower-cased like the login form (the database also keeps emails lower-case). Since ADR-047
// a new email is not applied here: it waits for the link sent to it (POST /me/email/confirm).
export const updateAccountBody = z
  .object({
    fullName: plainText(2, 100).optional(),
    email: z.string().max(320).trim().toLowerCase().pipe(z.email().max(254)).optional(),
    // Only needed (and only checked) when the email changes. Length cap only, like the login form.
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH).optional(),
  })
  .strict()
  .refine((body) => body.fullName !== undefined || body.email !== undefined, {
    path: ['fullName'],
    message: 'nothing_to_update',
  });

// POST /api/v1/me/email/confirm (ADR-047). Exactly the token from the link: 43 base64url characters, nothing else.
export const confirmEmailBody = z.object({ token: z.string().regex(EMAIL_CHANGE_TOKEN) }).strict();
