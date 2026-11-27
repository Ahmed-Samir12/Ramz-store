// The booking form of a service is stored as JSON (`services.form_schema`) and rendered by the client (T2.3).
// This file is the ONLY gate for that JSON: an admin can type anything into the editor, so the server
// checks the shape, the limits and the no-credentials rule (ADR-013) before it reaches the database.
import { z } from 'zod';

// ---- 1. The no-credentials guard ---------------------------------------------------------------
// The platform must never collect Absher, Nafath, Qiwa or any other password / one-time code.
// This list is a speed bump against a mistake, NOT a guarantee: a determined admin can always write a
// label that slips past it. The real protection is the policy, the warning text on the booking form
// and the length caps on free text.

// Arabic is compared in a simplified form: no diacritics or tatweel, alef variants and taa marbuta unified.
const ARABIC_MARKS = /[ً-ٰٟـ]/g;

function simplify(text) {
  return text
    .normalize('NFKC')
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

// Latin words must stand alone: "user_pin" and "pin code" match, "shipping" and "hotpot" do not.
const WORD = (words) => new RegExp(`(?<![a-z0-9])(?:${words})(?![a-z0-9])`);

const DENY = [
  WORD('password|passcode|passwd|otp|pin|cvv|cvc|nafath|absher|qiwa'),
  /(?:verification|security|one.?time)\s*(?:code|pass)/,
  /كلمه\s*(?:ال)?(?:مرور|سر)/, // كلمة المرور / كلمة السر
  /(?:ال)?رقم\s*(?:ال)?سري/, // الرقم السري
  /رمز\s*(?:ال)?(?:تحقق|دخول|مرور|سري)/, // رمز التحقق / رمز الدخول
  /نفاذ|ابشر/, // Nafath, Absher
  /(?:^|\s)قوى(?:\s|$)/, // Qiwa (as a whole word, so "أقوى" is fine)
];

export function looksLikeCredentialRequest(text) {
  const simple = simplify(String(text));
  return DENY.some((pattern) => pattern.test(simple));
}

// ---- 2. The shape -------------------------------------------------------------------------------
// Allowed `type` values: text, number, select, date, checkbox. Nothing else, so the renderer and the
// validator stay small.
const name = z.string().regex(/^[a-z][a-z0-9_]{0,30}$/);
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]*$/u);
const optionText = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{Cc}]*$/u);
const bound = z.number().int().min(-1_000_000).max(1_000_000);

const common = { name, label, required: z.boolean() };

const field = z.discriminatedUnion('type', [
  z
    .object({
      ...common,
      type: z.literal('text'),
      maxLength: z.number().int().min(1).max(300).default(300),
    })
    .strict(),
  z.object({ ...common, type: z.literal('number'), min: bound, max: bound }).strict(),
  z
    .object({ ...common, type: z.literal('select'), options: z.array(optionText).min(2).max(20) })
    .strict(),
  z.object({ ...common, type: z.literal('date') }).strict(),
  z.object({ ...common, type: z.literal('checkbox') }).strict(),
]);

// The one field name the system itself owns: PER_UNIT services collect the number of units in a field with this
// name, and that number becomes tickets.quantity (T2.5). See catalog-admin.rules.js for who may have it.
export const QUANTITY_FIELD = 'quantity';

export const MAX_FIELDS = 20;
export const MAX_JSON_LENGTH = 8000;

// Error `message` values below are stable keys: the admin screen turns them into Arabic sentences.
export const formSchema = z
  .object({ fields: z.array(field).max(MAX_FIELDS) })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set();
    value.fields.forEach((item, index) => {
      if (seen.has(item.name)) {
        ctx.addIssue({
          code: 'custom',
          message: 'duplicate_name',
          path: ['fields', index, 'name'],
        });
      }
      seen.add(item.name);

      if (item.type === 'number' && item.min > item.max) {
        ctx.addIssue({ code: 'custom', message: 'min_above_max', path: ['fields', index, 'min'] });
      }
      if (item.type === 'select' && new Set(item.options).size !== item.options.length) {
        ctx.addIssue({
          code: 'custom',
          message: 'duplicate_option',
          path: ['fields', index, 'options'],
        });
      }

      const texts = [
        ['name', item.name],
        ['label', item.label],
        ...(item.type === 'select' ? [['options', item.options.join(' ')]] : []),
      ];
      for (const [key, text] of texts) {
        if (looksLikeCredentialRequest(text)) {
          ctx.addIssue({
            code: 'custom',
            message: 'credential_field_not_allowed',
            path: ['fields', index, key],
          });
        }
      }
    });
  })
  // The database also refuses anything above 16 KB (CHECK constraint). This is the friendly error first.
  .refine((value) => JSON.stringify(value).length <= MAX_JSON_LENGTH, {
    message: 'form_too_large',
  });
