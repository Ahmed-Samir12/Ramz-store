import { z } from 'zod';
import { normalizeSaudiMobile } from '../../shared/phone.js';

// The same alphabet as booking/ticket-code.js (no 0, 1, I, L or O). test/tracking.schemas.test.js proves that every
// code the booking module can generate passes this schema, so the two cannot drift apart.
const CODE_PATTERN = /^RZ-?([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8})$/;

// Exported for the review form (T8.8), which identifies the customer the same way.
// Accepts "rz-abcd2345", " RZ-ABCD2345 " or "RZABCD2345" and always returns "RZ-ABCD2345".
export const publicCode = z
  .string()
  .trim()
  .max(20)
  .transform((value) => value.toUpperCase())
  .refine((value) => CODE_PATTERN.test(value), { message: 'invalid_ticket_code' })
  .transform((value) => `RZ-${value.match(CODE_PATTERN)[1]}`);

// Same phone rules as booking: any usual Saudi format (Arabic digits too) becomes 966XXXXXXXXX.
export const phone = z
  .string()
  .max(32)
  .refine((value) => normalizeSaudiMobile(value) !== null, { message: 'invalid_saudi_mobile' })
  .transform((value) => normalizeSaudiMobile(value));

export const trackBody = z.object({ publicCode, phone }).strict();
