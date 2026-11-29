import { z } from 'zod';
import { formSchema as storedFormSchema } from '../../shared/form-schema.js';
import { plainText, pgId, slugParam } from '../../shared/schemas.js';

export const createBookingBody = z
  .object({
    serviceSlug: slugParam,
    branchId: pgId,
    fullName: plainText(2, 80),
    phone: z.string().trim().min(1).max(32),
    email: z
      .string()
      .trim()
      .max(254)
      .pipe(z.email())
      .transform((value) => value.toLowerCase()),
    details: z.record(z.string(), z.unknown()),
    website: z.string().max(200).optional().default(''),
  })
  .strict();

export const bookingSlugParams = z.object({
  slug: slugParam,
});

// Stay below the database's existing 16 KB CHECK constraint.
// Measure UTF-8 bytes, not JavaScript character count.
export const MAX_DETAILS_BYTES = 12 * 1024;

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
      let schema = z
        .string()
        .trim()
        .max(field.maxLength)
        .regex(/^[^\p{Cc}]*$/u);

      if (field.required) schema = schema.min(1);
      else schema = schema.optional().default('');

      return schema;
    }

    case 'number': {
      const schema = z.number().int().min(field.min).max(field.max);

      return field.required
        ? z.preprocess(normalizeNumber, schema)
        : optionalPreprocess(normalizeNumber, schema);
    }

    case 'select': {
      const schema = z.enum(field.options);

      return field.required
        ? schema
        : z
            .union([schema, z.literal('')])
            .optional()
            .default('');
    }

    case 'date': {
      const schema = z.iso.date();

      return field.required
        ? schema
        : optionalPreprocess((value) => (value === '' ? undefined : value), schema);
    }

    case 'checkbox':
      // A required checkbox means the customer must tick it.
      return field.required ? z.literal(true) : z.boolean().optional().default(false);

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
