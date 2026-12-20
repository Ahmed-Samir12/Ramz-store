// Plans what `import-catalog.js` must do to bring a database's catalog in line with scripts/catalog-data.js (ADR-065).
// Pure: it receives the current rows and returns steps; nothing here touches the database, so it is unit-tested.
//
// Every entry is parsed with the SAME zod schemas the admin screen uses, so the file cannot hold anything the
// admin API would refuse (slug format, lengths, price text, pricing model + unit label, booking form rules).
//
// Rules:
// - Matching is by slug only. A slug in the file and the database is UPDATED (only the fields that differ, so a
//   second run plans nothing); a slug only in the file is CREATED.
// - Rows only in the database are never changed or hidden: they are listed as "not in the file" for a human.
// - An existing service keeps its booking form (an admin may have edited it). Only name, description, pricing,
//   group, order and "active" follow the file.
// - Required documents (ADR-067) are written to an existing service only while its stored list is EMPTY, so a list an
//   admin edited is never overwritten. A stored list that differs from the file is reported in `keptDocuments`.
// - A group never moves to another category (the admin API forbids it too): that is an error, not a step.
import {
  createCategoryBody,
  createGroupBody,
  createServiceBody,
  updateCategoryBody,
  updateGroupBody,
  updateServiceBody,
} from '../src/modules/catalog-admin/catalog-admin.schemas.js';
import { quantityIssues } from '../src/modules/catalog-admin/catalog-admin.rules.js';

const PLACEHOLDER_ID = 1; // ids are resolved when the step runs (a new category has no id yet)

function parseOrThrow(schema, value, what) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || '-'}: ${i.message}`);
    throw new Error(`${what} is invalid: ${issues.join('; ')}`);
  }
  return result.data;
}

const changed = (desired, current, fields) =>
  fields.filter((field) => desired[field] !== current[field]);

const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

// data = { categories, categoryOrder, groups, services, notesForm }
// current = { categories, groups, services } with ids, as the repository lists them
export function planCatalog(data, current) {
  const steps = [];
  const errors = [];
  const keptDocuments = [];
  const bySlug = (rows) => new Map(rows.map((row) => [row.slug, row]));
  const curCategories = bySlug(current.categories);
  const curGroups = bySlug(current.groups);
  const curServices = bySlug(current.services);
  const categoryIdToSlug = new Map(current.categories.map((c) => [c.id, c.slug]));
  const groupIdToSlug = new Map(current.groups.map((g) => [g.id, g.slug]));

  const unique = (rows, what) => {
    const seen = new Set();
    for (const row of rows) {
      if (seen.has(row.slug)) errors.push(`${what} ${row.slug} appears twice in the file`);
      seen.add(row.slug);
    }
  };
  unique(data.categories, 'category');
  unique(data.groups, 'group');
  unique(data.services, 'service');

  // ---- categories
  data.categories.forEach((category) => {
    const sortOrder = data.categoryOrder.indexOf(category.slug) + 1;
    if (sortOrder === 0) errors.push(`category ${category.slug} is missing from CATEGORY_ORDER`);
    const body = parseOrThrow(
      createCategoryBody,
      { ...category, sortOrder },
      `category ${category.slug}`,
    );
    const existing = curCategories.get(category.slug);
    if (!existing) {
      steps.push({ kind: 'category', action: 'create', slug: category.slug, body });
      return;
    }
    const fields = changed(body, existing, ['nameAr', 'sortOrder']);
    if (!existing.active) fields.push('active');
    if (fields.length === 0) return;
    const update = Object.fromEntries(fields.map((f) => [f, f === 'active' ? true : body[f]]));
    parseOrThrow(updateCategoryBody, update, `category ${category.slug}`);
    steps.push({
      kind: 'category',
      action: 'update',
      slug: category.slug,
      id: existing.id,
      body: update,
      fields,
    });
  });

  // ---- groups (order = position among the groups of the same category)
  const categorySlugs = new Set(data.categories.map((c) => c.slug));
  data.groups.forEach((group) => {
    if (!categorySlugs.has(group.categorySlug)) {
      errors.push(`group ${group.slug}: unknown category ${group.categorySlug}`);
      return;
    }
    const sortOrder =
      data.groups.filter((g) => g.categorySlug === group.categorySlug).indexOf(group) + 1;
    const { categorySlug, ...rest } = group;
    const body = parseOrThrow(
      createGroupBody,
      { ...rest, categoryId: PLACEHOLDER_ID, sortOrder },
      `group ${group.slug}`,
    );
    const existing = curGroups.get(group.slug);
    if (!existing) {
      steps.push({ kind: 'group', action: 'create', slug: group.slug, categorySlug, body });
      return;
    }
    if (categoryIdToSlug.get(existing.categoryId) !== categorySlug) {
      errors.push(
        `group ${group.slug} belongs to category ${categoryIdToSlug.get(existing.categoryId)} in the database, ` +
          `not ${categorySlug}: groups never move; give it a new slug`,
      );
      return;
    }
    const fields = changed(body, existing, ['nameAr', 'sortOrder']);
    if (!existing.active) fields.push('active');
    if (fields.length === 0) return;
    const update = Object.fromEntries(fields.map((f) => [f, f === 'active' ? true : body[f]]));
    parseOrThrow(updateGroupBody, update, `group ${group.slug}`);
    steps.push({
      kind: 'group',
      action: 'update',
      slug: group.slug,
      id: existing.id,
      body: update,
      fields,
    });
  });

  // ---- services (order = position among the services of the same group)
  const groupSlugs = new Set(data.groups.map((g) => g.slug));
  data.services.forEach((service) => {
    if (!groupSlugs.has(service.groupSlug)) {
      errors.push(`service ${service.slug}: unknown group ${service.groupSlug}`);
      return;
    }
    const sortOrder =
      data.services.filter((s) => s.groupSlug === service.groupSlug).indexOf(service) + 1;
    const { groupSlug, formSchema, ...rest } = service;
    const what = `service ${service.slug}`;
    const body = parseOrThrow(
      createServiceBody,
      {
        ...rest,
        serviceGroupId: PLACEHOLDER_ID,
        formSchema: formSchema ?? data.notesForm,
        sortOrder,
      },
      what,
    );
    const ruleIssues = quantityIssues(body);
    if (ruleIssues.length > 0) {
      errors.push(`${what}: ${ruleIssues.map((i) => i.message).join(', ')}`);
      return;
    }
    const existing = curServices.get(service.slug);
    if (!existing) {
      steps.push({ kind: 'service', action: 'create', slug: service.slug, groupSlug, body });
      return;
    }

    const fields = changed(body, existing, ['nameAr', 'descriptionAr', 'sortOrder']);
    const pricingDiffers =
      body.pricingModel !== existing.pricingModel ||
      body.priceHalalas !== existing.priceHalalas ||
      (body.priceUnitLabel ?? null) !== (existing.priceUnitLabel ?? null);
    const moves = groupIdToSlug.get(existing.serviceGroupId) !== groupSlug;
    const update = Object.fromEntries(fields.map((f) => [f, body[f]]));
    if (!sameList(body.requiredDocsAr, existing.requiredDocsAr)) {
      if (existing.requiredDocsAr.length === 0) {
        fields.push('requiredDocsAr');
        update.requiredDocsAr = body.requiredDocsAr;
      } else {
        keptDocuments.push(service.slug);
      }
    }
    if (pricingDiffers) {
      fields.push('pricing');
      // The admin update schema takes the three pricing fields together, price as riyal text.
      Object.assign(update, {
        pricingModel: service.pricingModel,
        price: service.price,
        priceUnitLabel: service.priceUnitLabel,
      });
    }
    if (!existing.active) {
      fields.push('active');
      update.active = true;
    }
    if (moves) fields.push('group');
    if (fields.length === 0) return;
    // A changed price model must still fit the STORED booking form (it is not replaced).
    if (pricingDiffers) {
      const issues = quantityIssues({ ...body, formSchema: existing.formSchema });
      if (issues.length > 0) {
        errors.push(
          `${what}: new pricing does not fit its current booking form (${issues[0].message})`,
        );
        return;
      }
    }
    const checkBody = moves ? { ...update, serviceGroupId: PLACEHOLDER_ID } : update;
    const parsed = parseOrThrow(updateServiceBody, checkBody, what);
    steps.push({
      kind: 'service',
      action: 'update',
      slug: service.slug,
      id: existing.id,
      groupSlug: moves ? groupSlug : undefined,
      body: parsed,
      fields,
    });
  });

  const inFile = (rows) => new Set(rows.map((r) => r.slug));
  const notInFile = {
    categories: current.categories
      .filter((r) => !inFile(data.categories).has(r.slug))
      .map((r) => r.slug),
    groups: current.groups.filter((r) => !inFile(data.groups).has(r.slug)).map((r) => r.slug),
    services: current.services
      .filter((r) => !inFile(data.services).has(r.slug))
      .map((r) => `${r.slug}${r.active ? '' : ' (already hidden)'}`),
  };

  return { steps, errors, notInFile, keptDocuments };
}
