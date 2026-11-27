import { describe, expect, it } from 'vitest';
import {
  checkFields,
  createField,
  createQuantityField,
  formSize,
  fromFormSchema,
  isBuilderCompatible,
  isLocked,
  MAX_FIELDS,
  moveField,
  newFieldName,
  syncQuantityField,
  toFormSchema,
} from './formBuilder.js';

const NAME = /^[a-z][a-z0-9_]{0,30}$/; // the server's rule

const saved = {
  fields: [
    { name: 'full_name', label: 'الاسم الكامل', type: 'text', required: true, maxLength: 100 },
    { name: 'age', label: 'العمر', type: 'number', required: false, min: 1, max: 120 },
    { name: 'kind', label: 'النوع', type: 'select', required: true, options: ['أ', 'ب'] },
    { name: 'when', label: 'التاريخ', type: 'date', required: false },
    { name: 'agree', label: 'أوافق', type: 'checkbox', required: true },
  ],
};

describe('newFieldName', () => {
  it('matches the server name rule and is never `quantity`', () => {
    for (let i = 0; i < 200; i += 1) {
      const name = newFieldName([]);
      expect(name).toMatch(NAME);
      expect(name).not.toBe('quantity');
    }
  });

  it('uses the crypto generator, and skips a name that is already taken', () => {
    const calls = [];
    // the first draw collides with an existing name, the second does not
    const draws = [new Uint8Array([0, 0, 0, 0, 0, 0]), new Uint8Array([1, 2, 3, 4, 5, 6])];
    const fill = (bytes) => {
      calls.push(bytes.length);
      return draws.shift();
    };
    expect(newFieldName(['f000000'], fill)).toBe('f123456');
    expect(calls).toEqual([6, 6]);
  });

  it('gives different names to many new fields', () => {
    const names = [];
    for (let i = 0; i < 100; i += 1) names.push(createField('text', names.slice()).name);
    expect(new Set(names).size).toBe(100);
  });
});

describe('saved schema <-> field states', () => {
  it('round-trips every field type without changing a byte', () => {
    expect(isBuilderCompatible(saved)).toBe(true);
    expect(toFormSchema(fromFormSchema(saved))).toEqual(saved);
    expect(JSON.stringify(toFormSchema(fromFormSchema(saved)))).toBe(JSON.stringify(saved));
  });

  it('marks loaded fields as saved (type locked) and keeps their names', () => {
    const fields = fromFormSchema(saved);
    expect(fields.every((field) => field.saved)).toBe(true);
    expect(fields.map((field) => field.name)).toEqual(saved.fields.map((field) => field.name));
  });

  it('writes explicit defaults: a text limit of 300 and number bounds of the system limit', () => {
    const text = { ...createField('text', []), label: 'ملاحظات' };
    const number = { ...createField('number', []), label: 'عدد' };
    const [t, n] = toFormSchema([text, number]).fields;
    expect(t.maxLength).toBe(300);
    expect(n).toMatchObject({ min: -1_000_000, max: 1_000_000 });
  });

  it('writes only the keys of each type, and drops blank options', () => {
    const select = {
      ...createField('select', []),
      label: 'نوع',
      options: [' أ ', '', 'ب', '  '],
      maxLength: '50', // left over from another type: must not be sent
      min: '3',
    };
    expect(toFormSchema([select]).fields[0]).toEqual({
      name: select.name,
      label: 'نوع',
      type: 'select',
      required: false,
      options: ['أ', 'ب'],
    });
  });

  it('keeps the order of the list', () => {
    const out = toFormSchema(fromFormSchema(saved)).fields.map((field) => field.name);
    expect(out).toEqual(['full_name', 'age', 'kind', 'when', 'agree']);
  });
});

describe('isBuilderCompatible: a schema the builder could not show without losing something', () => {
  const date = (over = {}) => ({ name: 'a', label: 'x', type: 'date', required: true, ...over });

  it.each([
    ['null', null],
    ['an array', []],
    ['an extra top-level key', { fields: [], extra: 1 }],
    ['fields that is not a list', { fields: {} }],
    ['an unknown type', { fields: [date({ type: 'file' })] }],
    ['an unknown key', { fields: [date({ hint: 'y' })] }],
    ['a key of another type', { fields: [date({ min: 1 })] }],
    ['a missing required flag', { fields: [{ name: 'a', label: 'x', type: 'date' }] }],
    ['a bad name', { fields: [date({ name: 'Bad Name' })] }],
    ['a duplicate name', { fields: [date(), date({ label: 'y' })] }],
    ['a number without bounds', { fields: [date({ type: 'number' })] }],
    [
      'too many fields',
      { fields: Array.from({ length: MAX_FIELDS + 1 }, (_, i) => date({ name: `f${i}` })) },
    ],
  ])('refuses %s', (_label, value) => {
    expect(isBuilderCompatible(value)).toBe(false);
  });

  it('accepts the empty form and a text field with no maxLength', () => {
    expect(isBuilderCompatible({ fields: [] })).toBe(true);
    expect(isBuilderCompatible({ fields: [date({ type: 'text' })] })).toBe(true);
  });
});

describe('moveField', () => {
  const list = fromFormSchema(saved);

  it('moves a field and never changes names or the other fields', () => {
    const moved = moveField(list, 1, -1);
    expect(moved.map((f) => f.name)).toEqual(['age', 'full_name', 'kind', 'when', 'agree']);
    expect(moved[0]).toBe(list[1]);
  });

  it('does nothing past the ends', () => {
    expect(moveField(list, 0, -1)).toBe(list);
    expect(moveField(list, list.length - 1, 1)).toBe(list);
  });
});

describe('the quantity field', () => {
  it('is added first for PER_UNIT: locked, named quantity, required, minimum 1', () => {
    const { fields, added } = syncQuantityField(fromFormSchema(saved), 'PER_UNIT');
    expect(added).toBe(true);
    expect(fields[0]).toMatchObject({
      name: 'quantity',
      type: 'number',
      required: true,
      min: '1',
      saved: false,
    });
    expect(isLocked(fields[0], 'PER_UNIT')).toBe(true);
    expect(isLocked(fields[1], 'PER_UNIT')).toBe(false);
  });

  it('is not added twice', () => {
    const once = syncQuantityField([], 'PER_UNIT').fields;
    expect(syncQuantityField(once, 'PER_UNIT')).toEqual({
      fields: once,
      added: false,
      removed: false,
    });
  });

  it('is removed when the price stops being per unit, and says so', () => {
    const withQty = syncQuantityField(fromFormSchema(saved), 'PER_UNIT').fields;
    for (const model of ['FIXED', 'MONTHLY']) {
      const result = syncQuantityField(withQty, model);
      expect(result.removed).toBe(true);
      expect(result.fields.some((f) => f.name === 'quantity')).toBe(false);
      expect(result.fields).toHaveLength(saved.fields.length);
    }
  });

  it('is only locked while the price is per unit', () => {
    expect(isLocked(createQuantityField(), 'FIXED')).toBe(false);
  });
});

describe('checkFields (usability only; the server decides)', () => {
  const ok = (over = {}) => ({ ...createField('text', []), label: 'عنوان', ...over });

  it('accepts a valid form', () => {
    expect(checkFields(fromFormSchema(saved), 'FIXED')).toEqual({});
  });

  it('asks for a label', () => {
    const field = ok({ label: '   ' });
    expect(checkFields([field], 'FIXED')[field.key].label).toBeTruthy();
  });

  it('checks a text limit, number bounds (integers, min <= max) and select options', () => {
    const text = ok({ maxLength: '301' });
    const number = ok({ type: 'number', min: '10', max: '1' });
    const decimal = ok({ type: 'number', min: '1.5' });
    const duplicate = ok({ type: 'select', options: ['أ', 'أ'] });
    const few = ok({ type: 'select', options: ['أ', ''] });
    const errors = checkFields([text, number, decimal, duplicate, few], 'FIXED');
    expect(errors[text.key].maxLength).toBeTruthy();
    expect(errors[number.key].min).toBeTruthy();
    expect(errors[decimal.key].min).toBeTruthy();
    expect(errors[duplicate.key].options).toBeTruthy();
    expect(errors[few.key].options).toBeTruthy();
  });

  it('allows empty number bounds (they become the system limits)', () => {
    expect(checkFields([ok({ type: 'number' })], 'FIXED')).toEqual({});
  });

  it('flags the reserved name outside PER_UNIT, and a quantity minimum below 1 inside it', () => {
    const quantity = createQuantityField();
    expect(checkFields([quantity], 'FIXED')[quantity.key].label).toBeTruthy();
    expect(checkFields([quantity], 'PER_UNIT')).toEqual({});
    expect(checkFields([{ ...quantity, min: '0' }], 'PER_UNIT')[quantity.key].min).toBeTruthy();
  });
});

describe('formSize', () => {
  it('measures the JSON that will be sent', () => {
    expect(formSize(fromFormSchema(saved))).toBe(JSON.stringify(saved).length);
  });
});
