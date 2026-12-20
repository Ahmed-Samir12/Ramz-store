import { z } from 'zod';
import { riyalsToHalalas } from '../../shared/money.js';
import { multilineText, newSlug, pgId, pgIdParam, plainText } from '../../shared/schemas.js';
import { formSchema, looksLikeCredentialRequest } from '../../shared/form-schema.js';
import { weeklyHoursSchema } from '../../shared/branch-hours.js';

// Input rules for /api/admin/{categories,service-groups,services,branches}.
// `.strict()` everywhere: a body with an unexpected field is rejected, not ignored.
// ADR-067: requiredDocsAr is information for the customer (what to prepare). Nothing is ever uploaded or collected.
// Slugs are accepted only when CREATING. They are part of public URLs (/s/:slug), so they never change.

export const idParams = z.object({ id: pgIdParam });

const sortOrder = z.number().int().min(0).max(9999);
const NEEDS_ONE_FIELD = { message: 'at least one field is required' };
const hasFields = (value) => Object.keys(value).length > 0;

// ---- categories, service groups, branches --------------------------------------------------------
export const createCategoryBody = z
  .object({ slug: newSlug, nameAr: plainText(2, 80), sortOrder: sortOrder.default(0) })
  .strict();

export const updateCategoryBody = z
  .object({
    nameAr: plainText(2, 80).optional(),
    sortOrder: sortOrder.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine(hasFields, NEEDS_ONE_FIELD);

export const createGroupBody = z
  .object({
    categoryId: pgId,
    slug: newSlug,
    nameAr: plainText(2, 80),
    sortOrder: sortOrder.default(0),
  })
  .strict();

// A group cannot be moved to another category (keeps the public URLs and breadcrumbs stable).
export const updateGroupBody = updateCategoryBody;

export const createBranchBody = z
  .object({
    slug: newSlug,
    nameAr: plainText(2, 80),
    addressAr: plainText(2, 200),
    weeklyHours: weeklyHoursSchema,
  })
  .strict();

export const updateBranchBody = z
  .object({
    nameAr: plainText(2, 80).optional(),
    addressAr: plainText(2, 200).optional(),
    weeklyHours: weeklyHoursSchema.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine(hasFields, NEEDS_ONE_FIELD);

// ---- services ------------------------------------------------------------------------------------
// The admin types riyals ("25.50"). It becomes integer halalas here, from the text, never with floats.
const price = z.string().transform((text, ctx) => {
  const halalas = riyalsToHalalas(text);
  if (halalas === null || halalas <= 0) {
    ctx.addIssue({ code: 'custom', message: 'invalid_price' });
    return z.NEVER;
  }
  return halalas;
});

const pricingModel = z.enum(['FIXED', 'PER_UNIT', 'MONTHLY']);
const priceUnitLabel = plainText(1, 40).nullable();

// The database rule (services_pricing_consistent): FIXED has no unit label, PER_UNIT and MONTHLY need one.
function checkUnitLabel(value, ctx) {
  const hasLabel = value.priceUnitLabel !== null && value.priceUnitLabel !== undefined;
  if (value.pricingModel === 'FIXED' && hasLabel) {
    ctx.addIssue({ code: 'custom', message: 'unit_label_not_allowed', path: ['priceUnitLabel'] });
  }
  if (value.pricingModel !== 'FIXED' && !hasLabel) {
    ctx.addIssue({ code: 'custom', message: 'unit_label_required', path: ['priceUnitLabel'] });
  }
}

// `price` (riyals text, already converted) becomes `priceHalalas`; FIXED always stores a null unit label.
function toStoredPricing({ price: halalas, ...rest }) {
  const out = { ...rest };
  if (halalas !== undefined) out.priceHalalas = halalas;
  if (rest.pricingModel === 'FIXED') out.priceUnitLabel = null;
  return out;
}

// The list tells customers what to prepare, so it follows the booking form's no-credentials rule (ADR-013).
const docs = z
  .array(
    plainText(1, 120).refine((text) => !looksLikeCredentialRequest(text), {
      message: 'credential_field_not_allowed',
    }),
  )
  .max(15);

export const createServiceBody = z
  .object({
    serviceGroupId: pgId,
    slug: newSlug,
    nameAr: plainText(2, 120),
    descriptionAr: multilineText(2, 2000),
    pricingModel,
    price,
    priceUnitLabel: priceUnitLabel.optional(),
    requiredDocsAr: docs.default([]),
    formSchema,
    sortOrder: sortOrder.default(0),
  })
  .strict()
  .superRefine(checkUnitLabel)
  .transform(toStoredPricing);

// On update the three pricing fields travel together (model + price + label), so the rule above can be
// checked without reading the current row.
export const updateServiceBody = z
  .object({
    serviceGroupId: pgId.optional(),
    nameAr: plainText(2, 120).optional(),
    descriptionAr: multilineText(2, 2000).optional(),
    pricingModel: pricingModel.optional(),
    price: price.optional(),
    priceUnitLabel: priceUnitLabel.optional(),
    requiredDocsAr: docs.optional(),
    formSchema: formSchema.optional(),
    sortOrder: sortOrder.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine(hasFields, NEEDS_ONE_FIELD)
  .superRefine((value, ctx) => {
    const touchesPricing =
      value.pricingModel !== undefined ||
      value.price !== undefined ||
      value.priceUnitLabel !== undefined;
    if (!touchesPricing) return;
    if (value.pricingModel === undefined || value.price === undefined) {
      ctx.addIssue({ code: 'custom', message: 'pricing_fields_together', path: ['pricingModel'] });
      return;
    }
    checkUnitLabel(value, ctx);
  })
  .transform(toStoredPricing);
