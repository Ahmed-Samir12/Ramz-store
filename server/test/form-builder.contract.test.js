import { describe, expect, it } from 'vitest';
import { services } from '../prisma/seed-data.js';
import { formSchema } from '../src/shared/form-schema.js';
import {
  createField,
  createQuantityField,
  fromFormSchema,
  isBuilderCompatible,
  syncQuantityField,
  toFormSchema,
} from '../../client/src/lib/formBuilder.js';
import { quantityIssues } from '../src/modules/catalog-admin/catalog-admin.rules.js';

// The visual builder (client) and the schema (server) are two implementations of one contract. This test feeds
// the builder's output to the REAL server schema, so they cannot drift apart without a failing test. The builder
// file has no imports, which is why a server test may load it.

describe('builder <-> server schema contract', () => {
  it.each(services.map((s) => [s.slug, s]))(
    'the seed form of %s loads in the builder and comes back identical',
    (_slug, service) => {
      const parsed = formSchema.parse(service.formSchema); // what the server would have stored
      expect(isBuilderCompatible(parsed)).toBe(true);
      expect(toFormSchema(fromFormSchema(parsed))).toEqual(parsed);
    },
  );

  it('every field type the builder can create is accepted by the server schema', () => {
    const fields = ['text', 'number', 'select', 'date', 'checkbox'].map((type, i) => ({
      ...createField(type, []),
      label: `حقل ${i}`,
      required: i % 2 === 0,
      options: type === 'select' ? ['أ', 'ب', 'ج'] : [],
    }));
    const out = toFormSchema(fields);
    const result = formSchema.safeParse(out);
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
    expect(result.data).toEqual(out); // the server changed nothing: no default was missing
  });

  it('the locked quantity field of a PER_UNIT service passes both the schema and the quantity rule', () => {
    const { fields } = syncQuantityField([], 'PER_UNIT');
    const out = toFormSchema(fields);
    expect(formSchema.safeParse(out).success).toBe(true);
    expect(
      quantityIssues({ pricingModel: 'PER_UNIT', priceHalalas: 100, formSchema: out }),
    ).toEqual([]);
    // with the system-limit maximum an expensive price is refused: the admin lowers the maximum
    expect(
      quantityIssues({ pricingModel: 'PER_UNIT', priceHalalas: 99_999_999, formSchema: out }),
    ).toHaveLength(1);
  });

  it('a generated name is accepted by the server schema, even next to the quantity field', () => {
    const quantity = createQuantityField();
    const other = { ...createField('date', [quantity.name]), label: 'تاريخ' };
    expect(formSchema.safeParse(toFormSchema([quantity, other])).success).toBe(true);
  });
});
