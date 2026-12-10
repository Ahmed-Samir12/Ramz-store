import { z } from 'zod';
import { pgIdParam, plainText } from '../../shared/schemas.js';
import { phone, publicCode } from '../tracking/tracking.schemas.js';
import { NAME_MAX, NAME_MIN, TEXT_MAX, TEXT_MIN } from './reviews.policy.js';

// Links are refused outright: a review with a link is almost always spam, and the admin should not have to read it.
const NO_LINKS = /(https?:\/\/|www\.)/i;

// Line breaks become spaces and runs of spaces one space: the homepage shows a short paragraph.
const reviewText = z
  .string()
  .transform((text) => text.replace(/\s+/g, ' ').trim())
  .pipe(
    z
      .string()
      .min(TEXT_MIN)
      .max(TEXT_MAX)
      .regex(/^[^\p{Cc}]*$/u)
      .refine((text) => !NO_LINKS.test(text), { message: 'links_not_allowed' }),
  );

// POST /api/v1/reviews. `consent` must be literally true: publishing needs the customer's yes. `website` is the
// honeypot (as on the booking form). `.strict()`: a body with a status or a ticket id is refused, not ignored.
export const submitBody = z
  .object({
    publicCode,
    phone,
    displayName: plainText(NAME_MIN, NAME_MAX),
    rating: z.number().int().min(1).max(5),
    text: reviewText,
    consent: z.literal(true),
    website: z.string().max(200).optional().default(''),
  })
  .strict();

export const reviewIdParams = z.object({ reviewId: pgIdParam }).strict();

export const adminListQuery = z
  .object({ status: z.enum(['PENDING', 'APPROVED', 'HIDDEN']).default('PENDING') })
  .strict();
