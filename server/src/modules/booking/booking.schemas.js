import { z } from 'zod';
import { MAX_FIELDS, formSchema as storedFormSchema } from '../../shared/form-schema.js';
import { ValidationError } from '../../shared/errors.js';
import { plainText, pgId, slugParam } from '../../shared/schemas.js';

// The customer's email (T5.6, ADR-041). zod's pattern (HTML5-like: no quoted local parts, no IP literals, no spaces or
// line breaks, ASCII only) plus the RFC 5321 lengths it does not check: 254 in total, 64 before the @, 63 per domain
// label. Lower-cased so one mailbox is one value (suppression list, ADR-041). Internationalised domains (.السعودية,
// punycode xn--) are refused by zod's pattern: a known limit, recorded in ADR-041.
export const bookingEmail = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .refine((value) => value.indexOf('@') <= 64, { message: 'local_part_too_long' })
  // zod runs these even after the email check failed: they must not assume an "@".
  .refine((value) => (value.split('@')[1] ?? '').split('.').every((label) => label.length <= 63), {
    message: 'domain_label_too_long',
  })
  .transform((value) => value.toLowerCase());

export const createBookingBody = z
  .object({
    serviceSlug: slugParam,
    branchId: pgId,
    fullName: plainText(2, 80),
    phone: z.string().trim().min(1).max(32),
    email: bookingEmail,
    details: z
      .record(z.string(), z.unknown())
      .refine((details) => Object.keys(details).length <= MAX_FIELDS, {
        message: 'too_many_answers',
      }),
    website: z.string().max(200).optional().default(''),
  })
  .strict();

export const bookingSlugParams = z.object({
  slug: slugParam,
});

// The Idempotency-Key header: one random UUID per form (the browser makes it with crypto.randomUUID()).
const idempotencyKey = z.uuid().transform((value) => value.toLowerCase());

export function requireIdempotencyKey(req, res, next) {
  const result = idempotencyKey.safeParse(req.get('idempotency-key'));

  if (!result.success) {
    return next(
      new ValidationError([
        {
          location: 'headers',
          path: 'idempotencyKey',
          code: 'invalid_format',
          message: 'invalid_idempotency_key',
        },
      ]),
    );
  }

  req.idempotencyKey = result.data;
  next();
}

// Stay below the database's existing 16 KB CHECK constraint.
// Measure UTF-8 bytes, not JavaScript character count.
export const MAX_DETAILS_BYTES = 12 * 1024;

// A missing required answer gets the stable message key `required`; the client turns it into Arabic.
const required = (issue) => (issue.input === undefined ? 'required' : undefined);

// '' and null mean "not answered": the answer is left out instead of being stored as an empty string.
const blankToUndefined = (value) =>
  value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value;

function normalizeNumber(value) {
  if (typeof value !== 'string') return value;

  const trimmed = value.trim();
  if (trimmed === '') return undefined;

  if (!/^-?\d+(?:\.0+)?$/.test(trimmed)) return Number.NaN;

  return Number(trimmed);
}

function optionalPreprocess(normalize, schema) {
  return z.preprocess(normalize, schema.optional());
}

function fieldValueSchema(field) {
  switch (field.type) {
    case 'text': {
      const schema = z
        .string({ error: required })
        .trim()
        .max(field.maxLength)
        .regex(/^[^\p{Cc}]*$/u, { message: 'control_characters' });

      return z.preprocess(blankToUndefined, field.required ? schema.min(1) : schema.optional());
    }

    case 'number': {
      const schema = z.number({ error: required }).int().min(field.min).max(field.max);

      return field.required
        ? z.preprocess(normalizeNumber, schema)
        : optionalPreprocess(normalizeNumber, schema);
    }

    case 'select': {
      const schema = z.enum(field.options, { error: required });

      return z.preprocess(blankToUndefined, field.required ? schema : schema.optional());
    }

    case 'date': {
      const schema = z.iso.date({ error: required });

      return z.preprocess(blankToUndefined, field.required ? schema : schema.optional());
    }

    case 'checkbox': {
      // A required checkbox means the customer must tick it.
      const box = z.boolean({ error: required });

      return field.required
        ? box.refine((value) => value === true, { message: 'must_be_checked' })
        : box.optional().default(false);
    }

    default:
      // The stored schema is validated before this function is called.
      throw new Error(`Unsupported booking field type: ${field.type}`);
  }
}

function assertQuantityConfiguration(fields, pricingModel) {
  const quantityFields = fields.filter((field) => field.name === 'quantity');

  if (pricingModel === 'PER_UNIT') {
    if (quantityFields.length !== 1) {
      throw new Error('Invalid PER_UNIT form: quantity field is missing or duplicated');
    }

    const quantity = quantityFields[0];

    if (
      quantity.type !== 'number' ||
      quantity.required !== true ||
      !Number.isInteger(quantity.min) ||
      quantity.min < 1
    ) {
      throw new Error('Invalid PER_UNIT form: quantity field configuration is invalid');
    }

    return;
  }

  if (quantityFields.length !== 0) {
    throw new Error('Invalid non-PER_UNIT form: quantity is reserved');
  }
}

export function parseStoredBookingForm(rawFormSchema, pricingModel) {
  const parsed = storedFormSchema.safeParse(rawFormSchema);

  if (!parsed.success) {
    throw new Error('Stored service form schema is invalid');
  }

  assertQuantityConfiguration(parsed.data.fields, pricingModel);

  return parsed.data;
}

// Same as parseStoredBookingForm, but answers null instead of throwing. The booking flow uses this one: a service
// whose stored form is broken is simply "not bookable" (404), never a 500.
export function tryParseStoredBookingForm(rawFormSchema, pricingModel) {
  try {
    return parseStoredBookingForm(rawFormSchema, pricingModel);
  } catch {
    return null;
  }
}

export function buildDetailsSchema(formSchema) {
  const shape = {};

  for (const field of formSchema.fields) {
    shape[field.name] = fieldValueSchema(field);
  }

  return z.object(shape).strict();
}

export function snapshotFields(fields) {
  return fields.map(({ name, label, type, required }) => ({
    name,
    label,
    type,
    required,
  }));
}

export function buildTicketDetails(formSchema, parsedValues) {
  // Remove undefined optional properties before passing JSON to Prisma.
  const values = JSON.parse(JSON.stringify(parsedValues));

  const details = {
    fields: snapshotFields(formSchema.fields),
    values,
  };

  const bytes = Buffer.byteLength(JSON.stringify(details), 'utf8');

  if (bytes > MAX_DETAILS_BYTES) {
    return null;
  }

  return details;
}
