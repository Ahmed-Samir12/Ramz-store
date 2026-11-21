import { describe, expect, it } from 'vitest';
import { branches, categories, serviceGroups, services } from '../prisma/seed-data.js';

const ALLOWED_TYPES = ['text', 'number', 'select', 'date', 'checkbox'];
// ADR-013: the platform never collects government or account credentials.
const CREDENTIAL_WORDS = /كلمة\s*(المرور|السر)|رمز\s*التحقق|password|otp|pin|نفاذ|أبشر|قوى/i;

const unique = (values) => new Set(values).size === values.length;

describe('seed data', () => {
  it('has unique slugs inside every collection', () => {
    for (const rows of [categories, branches, serviceGroups, services]) {
      expect(unique(rows.map((row) => row.slug))).toBe(true);
    }
  });

  it('only references categories and groups that exist', () => {
    const categorySlugs = new Set(categories.map((c) => c.slug));
    const groupSlugs = new Set(serviceGroups.map((g) => g.slug));
    for (const group of serviceGroups) expect(categorySlugs.has(group.categorySlug)).toBe(true);
    for (const service of services) expect(groupSlugs.has(service.groupSlug)).toBe(true);
  });

  it('gives every category at least one service', () => {
    for (const category of categories) {
      const groups = serviceGroups.filter((g) => g.categorySlug === category.slug);
      const count = services.filter((s) => groups.some((g) => g.slug === s.groupSlug)).length;
      expect(count, category.slug).toBeGreaterThan(0);
    }
  });

  it('prices are positive integer halalas that match the pricing model', () => {
    for (const service of services) {
      expect(Number.isInteger(service.priceHalalas), service.slug).toBe(true);
      expect(service.priceHalalas, service.slug).toBeGreaterThan(0);
      if (service.pricingModel === 'FIXED') expect(service.priceUnitLabel).toBeNull();
      else expect(service.priceUnitLabel, service.slug).toBeTruthy();
    }
  });

  it('form schemas follow the allowed shape and contain no credential fields', () => {
    for (const service of services) {
      const { fields } = service.formSchema;
      expect(fields.length).toBeLessThanOrEqual(20);
      expect(unique(fields.map((f) => f.name)), service.slug).toBe(true);

      for (const field of fields) {
        expect(field.name).toMatch(/^[a-z][a-z0-9_]{0,30}$/);
        expect(ALLOWED_TYPES).toContain(field.type);
        expect(typeof field.required).toBe('boolean');
        expect(`${field.name} ${field.label}`).not.toMatch(CREDENTIAL_WORDS);
        if (field.type === 'number') expect(field.min).toBeLessThanOrEqual(field.max);
        if (field.type === 'select') {
          expect(field.options.length).toBeGreaterThanOrEqual(2);
          expect(field.options.length).toBeLessThanOrEqual(20);
        }
        if (field.type === 'text') expect(field.maxLength).toBeLessThanOrEqual(300);
      }
    }
  });

  it('per-unit services expose a quantity field', () => {
    for (const service of services.filter((s) => s.pricingModel === 'PER_UNIT')) {
      expect(service.formSchema.fields.some((f) => f.name === 'quantity')).toBe(true);
    }
  });
});
