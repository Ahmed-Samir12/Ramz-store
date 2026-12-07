import { z } from 'zod';

// The largest value a Postgres `integer` column can hold. An id above this makes Postgres refuse
// the query, and the client would see a 500 instead of a clean 400/404.
export const PG_INT_MAX = 2_147_483_647;

// An id inside a JSON body (for example `serviceGroupId`).
export const pgId = z.number().int().positive().max(PG_INT_MAX);

// An :id in the URL. Digits only, so "1e3", "0x10" and " 5" are rejected instead of being
// converted by Number(). Use it like: validate({ params: z.object({ id: pgIdParam }) })
export const pgIdParam = z
  .string()
  .regex(/^\d{1,10}$/)
  .transform(Number)
  .pipe(pgId);

// A ticket code exactly as the booking issues it: RZ- and 8 characters of the generator's alphabet (no 0, 1, I, L, O).
// Used by the payment pages and the staff ticket pages.
export const ticketCode = z
  .string()
  .regex(/^RZ-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/, { message: 'invalid_ticket_code' });

// A slug that is only being LOOKED UP (public URLs). Same rule as the build guide.
export const slugParam = z.string().regex(/^[a-z0-9-]{1,60}$/);

// A slug that is being CREATED: lower-case words joined by single hyphens, no leading/trailing hyphen.
export const newSlug = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

// Text typed by an admin and later shown to visitors. Trimmed, length-limited, and free of control
// characters (they can break logs, emails and layouts). It is NOT HTML-cleaned: the site shows it as
// plain text, React escapes it, and emails must escape it too.
export const plainText = (min, max) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u);

// Same, for a description that may contain line breaks. Windows line breaks become "\n".
export const multilineText = (min, max) =>
  z
    .string()
    .transform((text) => text.replace(/\r\n?/g, '\n'))
    .pipe(
      z
        .string()
        .trim()
        .min(min)
        .max(max)
        .refine((text) => !/[^\P{Cc}\n\t]/u.test(text), { message: 'control_characters' }),
    );
