import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { resetDb } from '../helpers/db.js';
import { WEEK_9_TO_5 } from '../helpers/hours.js';

// The quantity / price / form rules (ADR-024) against the real ramz_test database: what only Postgres can prove
// is the row lock (two admins at once), the stored state the rules read, and that old tickets do not change.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

const ACTOR = 1;
const quantityForm = {
  fields: [
    { name: 'quantity', label: 'عدد النسخ', type: 'number', required: true, min: 1, max: 5 },
  ],
};
const note = { name: 'notes', label: 'ملاحظات', type: 'text', required: false, maxLength: 300 };

async function createGroup() {
  const category = await admin.createCategory(ACTOR, {
    slug: 'student',
    nameAr: 'طلاب',
    sortOrder: 0,
  });
  return admin.createGroup(ACTOR, {
    categoryId: category.id,
    slug: 'exams',
    nameAr: 'اختبارات',
    sortOrder: 0,
  });
}

const serviceData = (group, over) => ({
  serviceGroupId: group.id,
  nameAr: 'خدمة',
  descriptionAr: 'وصف',
  requiredDocsAr: [],
  sortOrder: 0,
  pricingModel: 'PER_UNIT',
  priceHalalas: 150,
  priceUnitLabel: 'للنسخة',
  formSchema: quantityForm,
  ...over,
});

integrationDescribe('quantity, price and form rules on a real database', () => {
  beforeEach(resetDb);

  it('keeps old tickets as they were when the model, price and form of the service change', async () => {
    const group = await createGroup();
    const service = await admin.createService(ACTOR, serviceData(group, { slug: 'copy' }));
    const branch = await admin.createBranch(ACTOR, {
      slug: 'b1',
      nameAr: 'فرع',
      addressAr: 'عنوان',
      weeklyHours: WEEK_9_TO_5,
    });
    const ticket = await prisma.ticket.create({
      data: {
        publicCode: 'RZ-CAT00003',
        serviceId: service.id,
        serviceNameSnapshot: service.nameAr,
        priceHalalas: 450,
        pricingModelSnapshot: 'PER_UNIT',
        priceUnitLabelSnapshot: 'للنسخة',
        unitPriceHalalas: 150,
        quantity: 3,
        branchId: branch.id,
        customerName: 'عميل',
        customerPhone: '+966500000000',
        customerEmail: 'c@example.test',
        details: { quantity: 3 },
        status: 'UNPAID',
      },
    });

    // PER_UNIT -> FIXED: the quantity field has to go in the same request.
    await admin.updateService(ACTOR, service.id, {
      pricingModel: 'FIXED',
      priceHalalas: 700,
      priceUnitLabel: null,
      formSchema: { fields: [] },
    });

    expect(await prisma.ticket.findUnique({ where: { id: ticket.id } })).toMatchObject({
      pricingModelSnapshot: 'PER_UNIT',
      priceUnitLabelSnapshot: 'للنسخة',
      unitPriceHalalas: 150,
      quantity: 3,
      priceHalalas: 450,
      details: { quantity: 3 },
    });
  });

  it('refuses a PER_UNIT service without a quantity field, and a price whose largest total overflows', async () => {
    const group = await createGroup();
    await expect(
      admin.createService(
        ACTOR,
        serviceData(group, { slug: 'no-qty', formSchema: { fields: [note] } }),
      ),
    ).rejects.toMatchObject({ status: 400, details: [{ message: 'quantity_field_required' }] });
    await expect(
      // 50 x 99,999,999 does not fit the 32-bit integer ticket total
      admin.createService(
        ACTOR,
        serviceData(group, {
          slug: 'too-big',
          priceHalalas: 99_999_999,
          formSchema: { fields: [{ ...quantityForm.fields[0], max: 50 }] },
        }),
      ),
    ).rejects.toMatchObject({ status: 400, details: [{ message: 'total_exceeds_limit' }] });
    expect(await prisma.service.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(2); // only the category and group
  });

  it('lets a field be removed or relabelled, but not change its type', async () => {
    const group = await createGroup();
    const service = await admin.createService(ACTOR, serviceData(group, { slug: 'copy' }));
    const optional = { ...note, name: 'fk3x9a2' };
    await admin.updateService(ACTOR, service.id, {
      formSchema: { fields: [...quantityForm.fields, optional] },
    });

    await expect(
      admin.updateService(ACTOR, service.id, {
        formSchema: {
          fields: [
            ...quantityForm.fields,
            { name: 'fk3x9a2', label: 'تاريخ', type: 'date', required: false },
          ],
        },
      }),
    ).rejects.toMatchObject({ status: 400, details: [{ message: 'field_type_changed' }] });

    await admin.updateService(ACTOR, service.id, {
      formSchema: { fields: [{ ...quantityForm.fields[0], label: 'عدد الصفحات' }] },
    });
    const stored = await prisma.service.findUnique({ where: { id: service.id } });
    expect(stored.formSchema.fields).toHaveLength(1);
    expect(stored.formSchema.fields[0].label).toBe('عدد الصفحات');
  });

  it('does not block a rename or a switch-off on an old row that already breaks the rules', async () => {
    const group = await createGroup();
    const legacy = await prisma.service.create({
      data: {
        serviceGroupId: group.id,
        slug: 'legacy',
        nameAr: 'قديمة',
        descriptionAr: 'وصف',
        pricingModel: 'PER_UNIT',
        priceHalalas: 100,
        priceUnitLabel: 'للوحدة',
        requiredDocsAr: [],
        formSchema: { fields: [note] }, // PER_UNIT without a quantity field
      },
    });
    await expect(
      admin.updateService(ACTOR, legacy.id, { nameAr: 'اسم جديد' }),
    ).resolves.toBeTruthy();
    await expect(admin.updateService(ACTOR, legacy.id, { active: false })).resolves.toBeTruthy();
    // touching the price makes the rules apply
    await expect(
      admin.updateService(ACTOR, legacy.id, {
        pricingModel: 'PER_UNIT',
        priceHalalas: 200,
        priceUnitLabel: 'للوحدة',
      }),
    ).rejects.toMatchObject({ details: [{ message: 'quantity_field_required' }] });
  });

  it('two admins editing one service at once never leave it breaking a rule (row lock)', async () => {
    const group = await createGroup();
    for (let round = 0; round < 8; round += 1) {
      const service = await admin.createService(
        ACTOR,
        serviceData(group, {
          slug: `race-${round}`,
          pricingModel: 'FIXED',
          priceUnitLabel: null,
          formSchema: { fields: [note] },
        }),
      );
      // A turns the service into PER_UNIT and brings its quantity field. B edits the form and, on its own, is
      // valid for a FIXED service. If both pass their check against the same old row, the service can end up
      // PER_UNIT with a form that has no quantity field.
      await Promise.allSettled([
        admin.updateService(ACTOR, service.id, {
          pricingModel: 'PER_UNIT',
          priceHalalas: 100,
          priceUnitLabel: 'للوحدة',
          formSchema: quantityForm,
        }),
        admin.updateService(ACTOR, service.id, {
          formSchema: { fields: [{ ...note, label: 'ملاحظات المستخدم' }] },
        }),
      ]);
      const stored = await prisma.service.findUnique({ where: { id: service.id } });
      const hasQuantity = stored.formSchema.fields.some((field) => field.name === 'quantity');
      expect(hasQuantity, `round ${round}: ${stored.pricingModel}`).toBe(
        stored.pricingModel === 'PER_UNIT',
      );
    }
  });
});
