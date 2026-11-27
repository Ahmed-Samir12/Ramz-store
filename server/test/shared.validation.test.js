import { describe, expect, it } from 'vitest';
import { formSchema, looksLikeCredentialRequest } from '../src/shared/form-schema.js';
import { riyalsToHalalas } from '../src/shared/money.js';
import {
  multilineText,
  newSlug,
  pgId,
  pgIdParam,
  PG_INT_MAX,
  plainText,
  slugParam,
} from '../src/shared/schemas.js';

describe('riyalsToHalalas', () => {
  it.each([
    ['25', 2500],
    ['25.5', 2550],
    ['25.50', 2550],
    ['0.05', 5],
    [' 25 ', 2500],
    ['999999.99', 99_999_999],
  ])('converts %s to %i halalas', (input, expected) => {
    expect(riyalsToHalalas(input)).toBe(expected);
  });

  it.each(['25.555', '-1', '1e3', '', '٢٥', '25,50', '1000000', '.5', '5.', 'abc'])(
    'rejects %j',
    (input) => {
      expect(riyalsToHalalas(input)).toBeNull();
    },
  );

  it('never produces floating point rounding errors', () => {
    expect(riyalsToHalalas('0.29')).toBe(29); // 0.29 * 100 is 28.999999999999996 in JavaScript
    expect(riyalsToHalalas('1.15')).toBe(115);
  });
});

describe('plain text helpers', () => {
  it('trims, limits length and rejects control characters', () => {
    const name = plainText(2, 10);
    expect(name.parse('  مرحبا  ')).toBe('مرحبا');
    expect(name.safeParse('a').success).toBe(false);
    expect(name.safeParse('a'.repeat(11)).success).toBe(false);
    expect(name.safeParse('ab\u0000cd').success).toBe(false);
    expect(name.safeParse('ab\ncd').success).toBe(false);
  });

  it('allows line breaks in a description but nothing else that is invisible', () => {
    const text = multilineText(2, 100);
    expect(text.parse('سطر 1\r\nسطر 2')).toBe('سطر 1\nسطر 2');
    expect(text.safeParse('ab\u0007cd').success).toBe(false);
  });
});

const field = (over = {}) => ({
  name: 'copies',
  label: 'عدد النسخ',
  type: 'number',
  required: true,
  min: 1,
  max: 500,
  ...over,
});
const check = (fields) => formSchema.safeParse({ fields });
const messages = (result) => result.error.issues.map((issue) => issue.message);

describe('formSchema', () => {
  it('accepts the shape from the build guide, and an empty form', () => {
    expect(
      check([
        field(),
        { name: 'notes', label: 'ملاحظات', type: 'text', required: false, maxLength: 300 },
      ]).success,
    ).toBe(true);
    expect(check([]).success).toBe(true);
  });

  it('accepts all five field types: text, number, select, date, checkbox', () => {
    const base = { label: 'عنوان', required: false };
    const result = check([
      { ...base, name: 'a', type: 'text' },
      { ...base, name: 'b', type: 'number', min: 0, max: 9 },
      { ...base, name: 'c', type: 'select', options: ['x', 'y'] },
      { ...base, name: 'd', type: 'date' },
      { ...base, name: 'e', type: 'checkbox' },
    ]);
    expect(result.success).toBe(true);
  });

  it('allows exactly 20 fields', () => {
    const fields = Array.from({ length: 20 }, (_, i) => field({ name: `f${i}` }));
    expect(check(fields).success).toBe(true);
  });

  it('gives text fields a default maximum of 300 characters', () => {
    const result = check([{ name: 'notes', label: 'ملاحظات', type: 'text', required: false }]);
    expect(result.data.fields[0].maxLength).toBe(300);
  });

  it('rejects more than 20 fields, unknown types, unknown keys and bad names', () => {
    expect(check(Array.from({ length: 21 }, (_, i) => field({ name: `f${i}` }))).success).toBe(
      false,
    );
    expect(check([field({ type: 'file' })]).success).toBe(false);
    expect(check([field({ extra: 1 })]).success).toBe(false);
    expect(check([field({ name: 'Copies' })]).success).toBe(false);
    expect(check([field({ name: '1copies' })]).success).toBe(false);
    expect(formSchema.safeParse({ fields: [], extra: true }).success).toBe(false);
  });

  it('rejects duplicate field names', () => {
    expect(messages(check([field(), field()]))).toContain('duplicate_name');
  });

  it('checks number, select and text limits', () => {
    expect(messages(check([field({ min: 10, max: 1 })]))).toContain('min_above_max');
    expect(check([field({ min: undefined })]).success).toBe(false);
    const select = (options) => ({
      name: 'kind',
      label: 'النوع',
      type: 'select',
      required: true,
      options,
    });
    expect(check([select(['a'])]).success).toBe(false); // needs at least 2 options
    expect(check([select(['a', 'b'])]).success).toBe(true);
    expect(messages(check([select(['a', 'a'])]))).toContain('duplicate_option');
    expect(check([select(Array.from({ length: 21 }, (_, i) => `o${i}`))]).success).toBe(false);
    const text = { name: 'notes', label: 'ملاحظات', type: 'text', required: false };
    expect(check([{ ...text, maxLength: 301 }]).success).toBe(false);
  });

  it('rejects a form that is too large', () => {
    const big = Array.from({ length: 20 }, (_, i) =>
      field({
        name: `f${i}`,
        label: 'ع'.repeat(80),
        type: 'select',
        min: undefined,
        max: undefined,
        options: Array.from({ length: 20 }, (_, j) => `خيار-${i}-${j}-${'x'.repeat(20)}`),
      }),
    );
    expect(messages(check(big))).toContain('form_too_large');
  });
});

describe('the no-credentials guard (ADR-013)', () => {
  it.each([
    'كلمة المرور',
    'كلمة السر',
    'كَلِمَةُ الْمُرُورِ', // with diacritics
    'رمز التحقق',
    'الرقم السري',
    'رقم سري',
    'حساب أبشر',
    'حساب ابشر',
    'رمز نفاذ',
    'حساب قوى',
    'Absher password',
    'user_pin',
    'OTP',
    'verification code',
  ])('blocks %s', (text) => {
    expect(looksLikeCredentialRequest(text)).toBe(true);
  });

  it.each([
    'عدد النسخ',
    'اسم الطالب',
    'رقم الهوية',
    'shipping_address',
    'hotpot',
    'passport_number',
    'أقوى',
    'تاريخ الميلاد',
  ])('allows %s', (text) => {
    expect(looksLikeCredentialRequest(text)).toBe(false);
  });

  it('applies to the name, the label and the options of every field', () => {
    const byLabel = check([field({ label: 'كلمة المرور' })]);
    expect(byLabel.error.issues[0].path).toEqual(['fields', 0, 'label']);
    const byName = check([field({ name: 'user_pin' })]);
    expect(messages(byName)).toContain('credential_field_not_allowed');
    const byOption = check([
      {
        name: 'kind',
        label: 'النوع',
        type: 'select',
        required: true,
        options: ['عادي', 'رمز التحقق'],
      },
    ]);
    expect(byOption.error.issues[0].path).toEqual(['fields', 0, 'options']);
  });
});

describe('id and slug schemas', () => {
  it('pgId accepts 1 up to the int4 maximum and nothing else', () => {
    expect(pgId.safeParse(1).success).toBe(true);
    expect(pgId.safeParse(PG_INT_MAX).success).toBe(true);
    for (const bad of [0, -1, 1.5, PG_INT_MAX + 1, 3_000_000_000, '5', null, NaN]) {
      expect(pgId.safeParse(bad).success).toBe(false);
    }
  });

  it('pgIdParam takes digits only and returns a number (never a 500 for a huge id)', () => {
    expect(pgIdParam.parse('42')).toBe(42);
    expect(pgIdParam.parse(String(PG_INT_MAX))).toBe(PG_INT_MAX);
    for (const bad of ['0', '-1', '1e3', '0x10', ' 5', '5 ', '', '2147483648', '99999999999']) {
      expect(pgIdParam.safeParse(bad).success).toBe(false);
    }
  });

  it('slugParam (lookup) and newSlug (create) have different strictness', () => {
    expect(slugParam.safeParse('a-b-1').success).toBe(true);
    expect(slugParam.safeParse('A').success).toBe(false);
    expect(newSlug.safeParse('copy-service').success).toBe(true);
    for (const bad of ['', 'New Slug', 'UPPER', '-x', 'x-', 'a--b', 'a_b', 'x'.repeat(61)]) {
      expect(newSlug.safeParse(bad).success).toBe(false);
    }
  });
});
