import { describe, expect, it } from 'vitest';
import {
  CATEGORY_ORDER,
  NOTES_FORM,
  catalogCategories,
  catalogGroups,
  catalogServices,
} from '../scripts/catalog-data.js';
import { catalogDocuments } from '../scripts/catalog-documents.js';
import { planCatalog } from '../scripts/catalog-import.plan.js';

// ADR-065: the client's catalog file and the import plan. No database: the plan is a pure function.
const data = {
  categories: catalogCategories,
  categoryOrder: CATEGORY_ORDER,
  groups: catalogGroups,
  services: catalogServices,
  notesForm: NOTES_FORM,
};
const empty = { categories: [], groups: [], services: [] };

// What the database would hold after applying a plan to an empty database (ids in creation order).
function applied(plan) {
  let id = 0;
  const out = { categories: [], groups: [], services: [] };
  const catId = new Map();
  const groupId = new Map();
  for (const step of plan.steps) {
    id += 1;
    if (step.kind === 'category') {
      catId.set(step.slug, id);
      out.categories.push({ id, ...step.body, active: true });
    } else if (step.kind === 'group') {
      groupId.set(step.slug, id);
      out.groups.push({ id, ...step.body, categoryId: catId.get(step.categorySlug), active: true });
    } else {
      out.services.push({
        id,
        ...step.body,
        serviceGroupId: groupId.get(step.groupSlug),
        priceUnitLabel: step.body.priceUnitLabel ?? null,
        active: true,
      });
    }
  }
  return out;
}

describe('the client catalog file (2026-12-13)', () => {
  const plan = planCatalog(data, empty);

  it('passes every admin rule and creates 4 categories, 17 groups and 91 services', () => {
    expect(plan.errors).toEqual([]);
    const count = (kind) => plan.steps.filter((s) => s.kind === kind).length;
    expect([count('category'), count('group'), count('service')]).toEqual([4, 17, 91]);
    expect(plan.steps.every((s) => s.action === 'create')).toBe(true);
  });

  it('has the client counts per section', () => {
    const groupCategory = new Map(catalogGroups.map((g) => [g.slug, g.categorySlug]));
    const per = {};
    for (const s of catalogServices) {
      const category = groupCategory.get(s.groupSlug);
      per[category] = (per[category] ?? 0) + 1;
    }
    expect(per).toEqual({ individual: 28, business: 29, companies: 30, packages: 4 });
  });

  it('stores prices as integer halalas, with the right pricing model', () => {
    const svc = (slug) => plan.steps.find((s) => s.slug === slug).body;
    expect(svc('social-security-registration')).toMatchObject({
      pricingModel: 'FIXED',
      priceHalalas: 12000,
      priceUnitLabel: null,
    });
    expect(svc('companies-vip-package')).toMatchObject({
      pricingModel: 'MONTHLY',
      priceHalalas: 1_000_000,
      priceUnitLabel: 'شهريًا',
    });
    expect(svc('business-employment-contracts')).toMatchObject({
      pricingModel: 'PER_UNIT',
      priceHalalas: 15000,
      priceUnitLabel: 'للعقد',
    });
    expect(svc('business-employment-contracts').formSchema.fields[0]).toMatchObject({
      name: 'quantity',
      type: 'number',
      min: 1,
    });
    expect(svc('official-letter').formSchema).toEqual(NOTES_FORM);
  });

  // ADR-067. The credential rule and the length limits are checked by the admin schema when the plan is built.
  it('has documents for every service and for nothing else', () => {
    expect(Object.keys(catalogDocuments).sort()).toEqual(catalogServices.map((s) => s.slug).sort());
    for (const [slug, { basis, source, docs }] of Object.entries(catalogDocuments)) {
      expect(docs.length, slug).toBeGreaterThan(0);
      expect(new Set(docs).size, slug).toBe(docs.length);
      expect(['OFFICIAL', 'PARTIAL', 'OFFICE'], slug).toContain(basis);
      // A list that claims an authority names where to check it; our own suggestion never claims one.
      if (basis === 'OFFICE') expect(source, slug).toBeNull();
      else expect(source, slug).toMatch(/^https:\/\//);
    }
    const created = plan.steps.filter((s) => s.kind === 'service');
    expect(created.every((s) => s.body.requiredDocsAr.length > 0)).toBe(true);
  });

  it('orders categories, groups and services as written', () => {
    const cats = plan.steps.filter((s) => s.kind === 'category');
    expect(cats.map((s) => [s.slug, s.body.sortOrder])).toEqual([
      ['individual', 1],
      ['business', 2],
      ['companies', 3],
      ['packages', 4],
    ]);
    const firstTwo = plan.steps.filter(
      (s) => s.kind === 'service' && s.groupSlug === 'individual-social-support',
    );
    expect(firstTwo.slice(0, 2).map((s) => s.body.sortOrder)).toEqual([1, 2]);
  });

  it('a second run plans nothing (safe to run again)', () => {
    const again = planCatalog(data, applied(plan));
    expect(again.errors).toEqual([]);
    expect(again.steps).toEqual([]);
  });
});

describe('planning against an existing database', () => {
  const base = () => applied(planCatalog(data, empty));

  it('updates only what differs, and sends the pricing fields together', () => {
    const current = base();
    const row = current.services.find((s) => s.slug === 'individual-government-appointments');
    Object.assign(row, { priceHalalas: 3000, descriptionAr: 'قديم', formSchema: { fields: [] } });
    const { steps, errors } = planCatalog(data, current);
    expect(errors).toEqual([]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ action: 'update', fields: ['descriptionAr', 'pricing'] });
    expect(steps[0].body).toMatchObject({ pricingModel: 'FIXED', priceHalalas: 7500 });
    expect(steps[0].body).not.toHaveProperty('formSchema'); // the stored booking form is kept
  });

  it('fills an empty document list, and never overwrites one an admin wrote', () => {
    const current = base();
    const row = (slug) => current.services.find((s) => s.slug === slug);
    row('official-letter').requiredDocsAr = [];
    row('professional-cv').requiredDocsAr = ['قائمة كتبها المدير'];
    const { steps, errors, keptDocuments } = planCatalog(data, current);
    expect(errors).toEqual([]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ slug: 'official-letter', fields: ['requiredDocsAr'] });
    expect(steps[0].body).toEqual({ requiredDocsAr: catalogDocuments['official-letter'].docs });
    expect(keptDocuments).toEqual(['professional-cv']);
  });

  it('shows a hidden listed service again, and moves a service to its group', () => {
    const current = base();
    const other = current.groups.find((g) => g.slug === 'individual-traffic');
    const row = current.services.find((s) => s.slug === 'official-letter');
    Object.assign(row, { active: false, serviceGroupId: other.id });
    const [step] = planCatalog(data, current).steps;
    expect(step).toMatchObject({ slug: 'official-letter', fields: ['active', 'group'] });
    expect(step.groupSlug).toBe('individual-writing-design');
  });

  it('never moves a group to another category: it is an error and nothing is planned for it', () => {
    const current = base();
    const group = current.groups.find((g) => g.slug === 'business-hr');
    group.categoryId = current.categories.find((c) => c.slug === 'companies').id;
    const { errors } = planCatalog(data, current);
    expect(errors.join()).toMatch(/business-hr .*groups never move/);
  });

  it('refuses a price model that does not fit the stored booking form', () => {
    const current = base();
    const row = current.services.find((s) => s.slug === 'business-employment-contracts');
    row.pricingModel = 'FIXED';
    row.priceUnitLabel = null;
    // file says PER_UNIT; the stored form (kept) has the quantity field, so this direction fits:
    expect(planCatalog(data, current).errors).toEqual([]);
    // the other way round: a stored form without quantity cannot become PER_UNIT
    row.formSchema = NOTES_FORM;
    expect(planCatalog(data, current).errors.join()).toMatch(/business-employment-contracts/);
  });

  it('lists rows that are not in the file and never plans changes to them', () => {
    const current = base();
    current.categories.push({
      id: 900,
      slug: 'student',
      nameAr: 'طلاب',
      sortOrder: 1,
      active: true,
    });
    current.services.push({ id: 901, slug: 'old-sample', active: false });
    const { steps, notInFile } = planCatalog(data, current);
    expect(steps).toEqual([]);
    expect(notInFile.categories).toEqual(['student']);
    expect(notInFile.services).toEqual(['old-sample (already hidden)']);
  });

  it('refuses an invalid file before planning anything (same rules as the admin screen)', () => {
    const bad = {
      ...data,
      services: [{ ...catalogServices[0], price: '12.345' }, ...catalogServices.slice(1)],
    };
    expect(() => planCatalog(bad, empty)).toThrow(/social-security-registration is invalid/);
    const dup = { ...data, services: [...catalogServices, catalogServices[0]] };
    expect(planCatalog(dup, empty).errors.join()).toMatch(/appears twice/);
  });
});
