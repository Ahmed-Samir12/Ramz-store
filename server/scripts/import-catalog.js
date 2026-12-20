// Loads the client's service catalog (scripts/catalog-data.js) into this database (ADR-065).
// The data file sits in scripts/ because the production image copies src/ and scripts/ only, not prisma/.
//
//   node --env-file=.env scripts/import-catalog.js --actor admin@example.com            (dry run: prints the plan)
//   node --env-file=.env scripts/import-catalog.js --actor admin@example.com --apply    (writes)
//   On the VPS: sudo ./ramz.sh import-catalog <admin email> [--apply]   (runs it inside the app container)
//
// - Dry run by default. Nothing is written without --apply.
// - Every write goes through the admin catalog service: the same validation, one transaction per row WITH its audit
//   row, attributed to --actor (an active admin). There is no direct table write here.
// - Safe to run again: matching is by slug and only differing fields are written, so a second run plans nothing.
// - Never hides or deletes: rows that are not in the file are listed for a human to decide (admin screen).
// - Not one transaction for the whole file: a failure stops at that row with the rows before it saved (each with its
//   audit). Fix the cause and run again; the plan then contains only what is left.
import { prisma } from '../src/database/prisma.js';
import * as catalog from '../src/modules/catalog-admin/catalog-admin.service.js';
import {
  CATEGORY_ORDER,
  NOTES_FORM,
  catalogCategories,
  catalogGroups,
  catalogServices,
} from './catalog-data.js';
import { planCatalog } from './catalog-import.plan.js';

function argValue(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : process.argv[at + 1];
}

const apply = process.argv.includes('--apply');
const actorEmail = argValue('--actor')?.toLowerCase();

function describe(step) {
  const what = `${step.action.toUpperCase().padEnd(6)} ${step.kind.padEnd(8)} ${step.slug}`;
  if (step.action === 'create') {
    const price =
      step.kind === 'service'
        ? ` | ${step.body.priceHalalas / 100} SAR ${step.body.pricingModel}${step.body.priceUnitLabel ? ` ${step.body.priceUnitLabel}` : ''}`
        : '';
    return `${what} | ${step.body.nameAr}${price}`;
  }
  return `${what} | ${step.fields.join(', ')}`;
}

try {
  if (!actorEmail)
    throw new Error('--actor <admin email> is required (the audit log names who made the change)');
  const actor = await prisma.employee.findUnique({
    where: { email: actorEmail },
    select: { id: true, role: true, active: true },
  });
  if (!actor || actor.role !== 'ADMIN' || !actor.active) {
    throw new Error('--actor must be the email of an active admin');
  }

  // Read-only snapshot of exactly the fields the plan compares.
  const current = {
    categories: await prisma.category.findMany({
      select: { id: true, slug: true, nameAr: true, sortOrder: true, active: true },
    }),
    groups: await prisma.serviceGroup.findMany({
      select: {
        id: true,
        slug: true,
        categoryId: true,
        nameAr: true,
        sortOrder: true,
        active: true,
      },
    }),
    services: await prisma.service.findMany({
      select: {
        id: true,
        slug: true,
        serviceGroupId: true,
        nameAr: true,
        descriptionAr: true,
        pricingModel: true,
        priceHalalas: true,
        priceUnitLabel: true,
        requiredDocsAr: true,
        formSchema: true,
        sortOrder: true,
        active: true,
      },
    }),
  };

  const { steps, errors, notInFile, keptDocuments } = planCatalog(
    {
      categories: catalogCategories,
      categoryOrder: CATEGORY_ORDER,
      groups: catalogGroups,
      services: catalogServices,
      notesForm: NOTES_FORM,
    },
    current,
  );

  if (errors.length > 0) {
    console.error('The catalog file has problems; nothing was written:');
    for (const error of errors) console.error(`  - ${error}`);
    process.exitCode = 1;
  } else {
    for (const step of steps) console.log(describe(step));
    const count = (kind, action) =>
      steps.filter((s) => s.kind === kind && s.action === action).length;
    console.log(
      `\nPlan: categories +${count('category', 'create')} ~${count('category', 'update')}, ` +
        `groups +${count('group', 'create')} ~${count('group', 'update')}, ` +
        `services +${count('service', 'create')} ~${count('service', 'update')}`,
    );
    for (const [kind, slugs] of Object.entries(notInFile)) {
      if (slugs.length > 0)
        console.log(`Not in the file (left as they are) ${kind}: ${slugs.join(', ')}`);
    }
    if (keptDocuments.length > 0) {
      console.log(
        `Documents differ from the file, kept as stored (edit them in the admin screen): ${keptDocuments.join(', ')}`,
      );
    }

    if (!apply) {
      console.log('\nDry run: nothing written. Run again with --apply to write.');
    } else if (steps.length === 0) {
      console.log('\nNothing to do: the database already matches the file.');
    } else {
      const categoryIds = new Map(current.categories.map((c) => [c.slug, c.id]));
      const groupIds = new Map(current.groups.map((g) => [g.slug, g.id]));
      for (const step of steps) {
        if (step.kind === 'category') {
          const row =
            step.action === 'create'
              ? await catalog.createCategory(actor.id, step.body)
              : await catalog.updateCategory(actor.id, step.id, step.body);
          categoryIds.set(step.slug, row.id);
        } else if (step.kind === 'group') {
          const row =
            step.action === 'create'
              ? await catalog.createGroup(actor.id, {
                  ...step.body,
                  categoryId: categoryIds.get(step.categorySlug),
                })
              : await catalog.updateGroup(actor.id, step.id, step.body);
          groupIds.set(step.slug, row.id);
        } else if (step.action === 'create') {
          await catalog.createService(actor.id, {
            ...step.body,
            serviceGroupId: groupIds.get(step.groupSlug),
          });
        } else {
          // The plan holds a placeholder group id; the real one is known only now.
          const { serviceGroupId: _placeholder, ...body } = step.body;
          await catalog.updateService(
            actor.id,
            step.id,
            step.groupSlug ? { ...body, serviceGroupId: groupIds.get(step.groupSlug) } : body,
          );
        }
        console.log(`done   ${step.kind} ${step.slug}`);
      }
      console.log(`\nApplied ${steps.length} changes.`);
    }
  }
} catch (err) {
  console.error(`import failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
