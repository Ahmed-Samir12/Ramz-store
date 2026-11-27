import { z } from 'zod';
import { pgId, pgIdParam } from '../../shared/schemas.js';

const email = z.string().max(320).trim().toLowerCase().pipe(z.email().max(254));
const fullName = z.string().trim().min(2).max(100);
const branchId = pgId;
const maxOpenTickets = z.number().int().min(1).max(20); // the database CHECK uses the same range

// `.strict()` everywhere: a body with a `role`, `active` or `passwordHash` field is rejected, not ignored.
// There is deliberately NO password and NO role field: the server makes the password, and admins
// are created from the command line only (ADR-022).
export const createEmployeeBody = z
  .object({ fullName, email, branchId, maxOpenTickets: maxOpenTickets.default(3) })
  .strict();

export const updateEmployeeBody = z
  .object({
    fullName: fullName.optional(),
    email: email.optional(),
    branchId: branchId.optional(),
    maxOpenTickets: maxOpenTickets.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'at least one field is required' });

export const employeeIdParams = z.object({ id: pgIdParam });
