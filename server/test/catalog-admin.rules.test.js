import { describe, expect, it } from 'vitest';
import {
  quantityIssues,
  typeChangeIssues,
  updateServiceIssues,
} from '../src/modules/catalog-admin/catalog-admin.rules.js';
import { totalHalalas } from '../src/shared/money.js';

const qty = (over = {}) => ({
  name: 'quantity',
  label: 'عدد النسخ',
  type: 'number',
  required: true,
  min: 1,
  max: 500,
  ...over,
});
const note = { name: 'notes', label: 'ملاحظات', type: 'text', required: false, maxLength: 300 };
const form = (...fields) => ({ fields });
const keys = (issues) => issues.map((i) => `${i.path}:${i.message}`);

describe('quantity rule', () => {
  it('PER_UNIT needs exactly one valid quantity field', () => {
    const base = { pricingModel: 'PER_UNIT', priceHalalas: 300 };
    expect(quantityIssues({ ...base, formSchema: form(qty(), note) })).toEqual([]);
    expect(keys(quantityIssues({ ...base, formSchema: form(note) }))).toEqual([
      'formSchema:quantity_field_required',
    ]);
    expect(keys(quantityIssues({ ...base, formSchema: { fields: [] } }))).toEqual([
      'formSchema:quantity_field_required',
    ]);
  });

  it.each([
    ['type', { type: 'text' }, 'type'],
    ['required', { required: false }, 'required'],
    ['min of 0', { min: 0 }, 'min'],
    ['negative min', { min: -5 }, 'min'],
  ])('PER_UNIT refuses a quantity field with a bad %s', (_label, over, path) => {
    const issues = quantityIssues({
      pricingModel: 'PER_UNIT',
      priceHalalas: 300,
      formSchema: form(note, qty(over)),
    });
    expect(keys(issues)).toContain(`formSchema.fields.1.${path}:quantity_field_invalid`);
  });

  it.each(['FIXED', 'MONTHLY'])('%s reserves the name: quantity is always 1', (pricingModel) => {
    expect(quantityIssues({ pricingModel, priceHalalas: 100, formSchema: form(note) })).toEqual([]);
    expect(
      keys(quantityIssues({ pricingModel, priceHalalas: 100, formSchema: form(note, qty()) })),
    ).toEqual(['formSchema.fields.1.name:quantity_field_not_allowed']);
  });

  it('refuses a price x maximum quantity that does not fit the integer total', () => {
    const at = (priceHalalas, max) =>
      quantityIssues({
        pricingModel: 'PER_UNIT',
        priceHalalas,
        formSchema: form(qty({ max })),
      });
    expect(at(2_147_483_647, 1)).toEqual([]); // exactly the limit
    expect(keys(at(2_147_483_647, 2))).toEqual(['formSchema.fields.0.max:total_exceeds_limit']);
    expect(keys(at(99_999_999, 500))).toEqual(['formSchema.fields.0.max:total_exceeds_limit']);
    expect(at(300, 500)).toEqual([]);
  });

  it('tolerates an odd stored form', () => {
    expect(quantityIssues({ pricingModel: 'FIXED', formSchema: null })).toEqual([]);
    expect(quantityIssues({ pricingModel: 'FIXED', formSchema: { fields: 'x' } })).toEqual([]);
    expect(keys(quantityIssues({ pricingModel: 'PER_UNIT', formSchema: {} }))).toEqual([
      'formSchema:quantity_field_required',
    ]);
  });
});

describe('same name, same type', () => {
  it('flags a field whose type changed, and only that', () => {
    const before = form(note, {
      name: 'age',
      label: 'العمر',
      type: 'number',
      required: true,
      min: 1,
      max: 9,
    });
    const after = form(
      { ...note, label: 'ملاحظات جديدة', maxLength: 100 }, // label and limit may change
      { name: 'age', label: 'العمر', type: 'text', required: true },
      { name: 'fnew123', label: 'جديد', type: 'date', required: false }, // new names are free
    );
    expect(keys(typeChangeIssues(before, after))).toEqual([
      'formSchema.fields.1.type:field_type_changed',
    ]);
  });

  it('allows removing a field and reordering', () => {
    const before = form(note, qty());
    expect(typeChangeIssues(before, form(qty()))).toEqual([]);
    expect(typeChangeIssues(before, form(qty(), note))).toEqual([]);
  });
});

describe('update: the rules run only when the request touches them', () => {
  const stored = (over = {}) => ({
    pricingModel: 'PER_UNIT',
    priceHalalas: 300,
    formSchema: form(qty()),
    ...over,
  });

  it('does not block a rename, a reorder or an on/off switch on a row that already breaks the rules', () => {
    const legacy = stored({ formSchema: form(note) }); // PER_UNIT without quantity (an old row)
    expect(updateServiceIssues(legacy, { active: false })).toEqual([]);
    expect(updateServiceIssues(legacy, { nameAr: 'اسم', sortOrder: 3 })).toEqual([]);
  });

  it('uses the stored form when only the model changes', () => {
    const fixed = stored({ pricingModel: 'FIXED', formSchema: form(note) });
    expect(
      keys(updateServiceIssues(fixed, { pricingModel: 'PER_UNIT', priceHalalas: 300 })),
    ).toEqual(['formSchema:quantity_field_required']);
    const perUnit = stored();
    expect(
      keys(updateServiceIssues(perUnit, { pricingModel: 'FIXED', priceHalalas: 300 })),
    ).toEqual(['formSchema.fields.0.name:quantity_field_not_allowed']);
  });

  it('uses the stored model when only the form changes', () => {
    expect(keys(updateServiceIssues(stored(), { formSchema: form(note) }))).toEqual([
      'formSchema:quantity_field_required',
    ]);
    expect(updateServiceIssues(stored(), { formSchema: form(note, qty({ max: 20 })) })).toEqual([]);
  });

  it('re-checks the overflow when only the price changes', () => {
    expect(keys(updateServiceIssues(stored(), { priceHalalas: 99_999_999 }))).toEqual([
      'formSchema.fields.0.max:total_exceeds_limit',
    ]);
  });
});

describe('totalHalalas', () => {
  it('multiplies integers', () => {
    expect(totalHalalas(300, 7)).toBe(2100);
    expect(totalHalalas(0, 3)).toBe(0);
    expect(totalHalalas(2_147_483_647, 1)).toBe(2_147_483_647);
  });

  it.each([
    [300, 0],
    [300, -1],
    [300, 1.5],
    [300, '2'],
    [300, NaN],
    [-1, 2],
    [1.5, 2],
    [2_147_483_647, 2], // would overflow the int4 column
    [99_999_999, 22],
    [Number.MAX_SAFE_INTEGER, 2],
  ])('returns null for unit %s x quantity %s', (unit, quantity) => {
    expect(totalHalalas(unit, quantity)).toBeNull();
  });
});
