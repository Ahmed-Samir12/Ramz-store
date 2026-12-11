import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import * as publicCatalog from '../../src/modules/catalog/catalog.service.js';
import { resetDb } from '../helpers/db.js';
import { WEEK_9_TO_5 } from '../helpers/hours.js';

// Runs against the real ramz_test database (needs TEST_DATABASE_URL, like the other integration tests).
// It proves what the mocked route tests cannot: the unique-slug error, the transaction with its audit row,
// the branch lock and counts, and that switching something off really hides it from the public API.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;

const ACTOR = 1; // audit_log.actor_id has no foreign key, so no employee row is needed for these tests
const form = {
  fields: [
    { name: 'quantity', label: 'عدد النسخ', type: 'number', required: true, min: 1, max: 5 },
  ],
};

async function createTree() {
  const category = await admin.createCategory(ACTOR, {
    slug: 'student',
    nameAr: 'طلاب',
    sortOrder: 1,
  });
  const group = await admin.createGroup(ACTOR, {
    categoryId: category.id,
    slug: 'exams',
    nameAr: 'اختبارات',
    sortOrder: 1,
  });
  const service = await admin.createService(ACTOR, {
    serviceGroupId: group.id,
    slug: 'copy',
    nameAr: 'تصوير',
    descriptionAr: 'وصف',
    pricingModel: 'PER_UNIT',
    priceHalalas: 150,
    priceUnitLabel: 'للنسخة',
    requiredDocsAr: [],
    formSchema: form,
    sortOrder: 1,
  });
  return { category, group, service };
}

const auditActions = async () =>
  (await prisma.auditLog.findMany({ orderBy: { id: 'asc' } })).map(
    (row) => `${row.targetType}:${row.action}`,
  );

integrationDescribe('admin catalog on a real database', () => {
  beforeEach(resetDb);

  it('creates the whole tree, shows it on the public site, and writes one audit row per change', async () => {
    const { service } = await createTree();
    expect(service.priceHalalas).toBe(150);
    expect(service.formSchema).toEqual(form);

    const publicView = await publicCatalog.getCatalog();
    expect(publicView.categories[0].serviceGroups[0].services[0].slug).toBe('copy');
    expect(await auditActions()).toEqual([
      'category:category.create',
      'service_group:service_group.create',
      'service:service.create',
    ]);
  });

  it('answers a duplicate slug with SLUG_TAKEN and leaves no audit row behind', async () => {
    await admin.createCategory(ACTOR, { slug: 'student', nameAr: 'طلاب', sortOrder: 0 });
    await expect(
      admin.createCategory(ACTOR, { slug: 'student', nameAr: 'غير', sortOrder: 0 }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'SLUG_TAKEN',
    });
    expect(await prisma.auditLog.count()).toBe(1);
  });

  it('writes an audit row with actor, action, target type and target id, and nothing else', async () => {
    const category = await admin.createCategory(ACTOR, {
      slug: 'student',
      nameAr: 'طلاب',
      sortOrder: 0,
    });
    await admin.updateCategory(ACTOR, category.id, { nameAr: 'اسم جديد', active: false });
    const rows = await prisma.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual([
      'category.create',
      'category.update',
      'category.deactivate',
    ]);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        ['action', 'actorId', 'createdAt', 'id', 'targetId', 'targetType'].sort(),
      );
      expect(row).toMatchObject({
        actorId: ACTOR,
        targetType: 'category',
        targetId: String(category.id),
      });
    }
  });

  it('saves the change and its audit row together or not at all', async () => {
    // audit_log.actor_id is an int4: an actor above 2147483647 makes ONLY the audit insert fail,
    // after the category insert already ran inside the same transaction.
    const badActor = 3_000_000_000;
    await expect(
      admin.createCategory(badActor, { slug: 'student', nameAr: 'طلاب', sortOrder: 0 }),
    ).rejects.toBeTruthy();
    expect(await prisma.category.count()).toBe(0);

    const category = await admin.createCategory(ACTOR, {
      slug: 'student',
      nameAr: 'طلاب',
      sortOrder: 0,
    });
    await expect(
      admin.updateCategory(badActor, category.id, { active: false }),
    ).rejects.toBeTruthy();
    expect((await prisma.category.findUnique({ where: { id: category.id } })).active).toBe(true);
  });

  it('hides a deactivated service, group or category from the public API, with the same 404', async () => {
    const { category, group, service } = await createTree();

    await admin.updateService(ACTOR, service.id, { active: false });
    await expect(publicCatalog.getService('copy')).rejects.toMatchObject({ status: 404 });
    expect((await publicCatalog.getCatalog()).categories[0].serviceGroups).toEqual([]); // empty group is hidden

    await admin.updateService(ACTOR, service.id, { active: true });
    await expect(publicCatalog.getService('copy')).resolves.toBeTruthy();

    await admin.updateGroup(ACTOR, group.id, { active: false });
    await expect(publicCatalog.getService('copy')).rejects.toMatchObject({ status: 404 });
    await admin.updateGroup(ACTOR, group.id, { active: true });

    await admin.updateCategory(ACTOR, category.id, { active: false });
    await expect(publicCatalog.getService('copy')).rejects.toMatchObject({ status: 404 });
    await expect(publicCatalog.getCategory('student')).rejects.toMatchObject({ status: 404 });
    expect((await publicCatalog.getCatalog()).categories).toEqual([]);
  });

  it('keeps the price of an existing ticket when the service price changes', async () => {
    const { service } = await createTree();
    const branch = await admin.createBranch(ACTOR, {
      slug: 'b1',
      nameAr: 'فرع',
      addressAr: 'عنوان',
      weeklyHours: WEEK_9_TO_5,
    });
    const ticket = await prisma.ticket.create({
      data: {
        publicCode: 'RZ-CAT00001',
        serviceId: service.id,
        serviceNameSnapshot: service.nameAr,
        priceHalalas: 150,
        pricingModelSnapshot: 'PER_UNIT',
        unitPriceHalalas: 150,
        quantity: 1,
        branchId: branch.id,
        customerName: 'عميل',
        customerPhone: '+966500000000',
        customerEmail: 'c@example.test',
        details: {},
        status: 'UNPAID',
      },
    });
    await admin.updateService(ACTOR, service.id, {
      pricingModel: 'PER_UNIT',
      priceHalalas: 999,
      priceUnitLabel: 'للنسخة',
    });
    expect((await prisma.ticket.findUnique({ where: { id: ticket.id } })).priceHalalas).toBe(150);
  });

  it('refuses to move a service to a group that does not exist', async () => {
    const { service } = await createTree();
    await expect(
      admin.updateService(ACTOR, service.id, { serviceGroupId: 999_999 }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('only allows what the database CHECK allows (FIXED without a label, or a label with the other models)', async () => {
    const { group } = await createTree();
    const base = {
      serviceGroupId: group.id,
      nameAr: 'خدمة',
      descriptionAr: 'وصف',
      requiredDocsAr: [],
      formSchema: { fields: [] },
      sortOrder: 0,
    };
    // The Zod layer prevents this; here we check that the database itself is the last line of defence.
    await expect(
      admin.createService(ACTOR, {
        ...base,
        slug: 'bad-fixed',
        pricingModel: 'FIXED',
        priceHalalas: 100,
        priceUnitLabel: 'x',
      }),
    ).rejects.toBeTruthy();
    await expect(
      admin.createService(ACTOR, {
        ...base,
        slug: 'bad-price',
        pricingModel: 'FIXED',
        priceHalalas: 0,
        priceUnitLabel: null,
      }),
    ).rejects.toBeTruthy();
    expect(
      await prisma.service.count({ where: { slug: { in: ['bad-fixed', 'bad-price'] } } }),
    ).toBe(0);
  });

  // ADR-061 (expand step): structured hours, the free text the previous release still reads, and the trigger that
  // keeps the two honest after a rollback.
  describe('branch hours', () => {
    const LINES_9_TO_5 = [
      { days: 'السبت – الخميس', times: '9:00 ص – 5:00 م' },
      { days: 'الجمعة', times: 'مغلق' },
    ];

    it('shows unconverted text as it is, then saves structured hours with an Arabic text copy', async () => {
      const row = await prisma.branch.create({
        data: {
          slug: 'old',
          nameAr: 'فرع قديم',
          addressAr: 'عنوان',
          legacyWorkingHours: 'السبت إلى الخميس 9 ص (Asia/Riyadh)',
        },
      });
      expect((await admin.getBranch(row.id)).hours).toEqual([
        { days: '', times: 'السبت إلى الخميس 9 ص' },
      ]);

      const saved = await admin.updateBranch(ACTOR, row.id, { weeklyHours: WEEK_9_TO_5 });
      expect(saved.weeklyHours).toEqual(WEEK_9_TO_5);
      expect(saved.hours).toEqual(LINES_9_TO_5);
      // The previous release reads this column: it gets readable 12-hour Arabic text.
      expect(saved.legacyWorkingHours).toBe('السبت – الخميس: 9:00 ص – 5:00 م؛ الجمعة: مغلق');
    });

    it('keeps the structured hours when this release saves them again, even with a new text copy', async () => {
      const branch = await admin.createBranch(ACTOR, {
        slug: 'k1',
        nameAr: 'ف',
        addressAr: 'ع',
        weeklyHours: WEEK_9_TO_5,
      });
      await prisma.$executeRaw`UPDATE branches SET working_hours = 'نص قديم الصيغة' WHERE id = ${branch.id}`;
      // ^ an edit by the previous release (text only): the structured hours were dropped, the text wins.
      expect((await admin.getBranch(branch.id)).hours).toEqual([
        { days: '', times: 'نص قديم الصيغة' },
      ]);

      await admin.updateBranch(ACTOR, branch.id, { weeklyHours: WEEK_9_TO_5 });
      await admin.updateBranch(ACTOR, branch.id, { weeklyHours: WEEK_9_TO_5 }); // same hours again
      await admin.updateBranch(ACTOR, branch.id, { nameAr: 'اسم آخر' });
      expect((await admin.getBranch(branch.id)).hours).toEqual(LINES_9_TO_5);
    });

    it('starts a row with no hours as text-only, and refuses a broken shape', async () => {
      const row = await prisma.branch.create({ data: { slug: 'd1', nameAr: 'ف', addressAr: 'ع' } });
      expect(row.weeklyHours).toBeNull();
      expect(row.legacyWorkingHours).toBe('');
      await expect(
        prisma.$executeRaw`UPDATE branches SET weekly_hours = '{"sat":[]}'::jsonb WHERE id = ${row.id}`,
      ).rejects.toThrow();
    });
  });

  describe('switching a branch off', () => {
    let branch;
    beforeEach(async () => {
      branch = await admin.createBranch(ACTOR, {
        slug: 'b1',
        nameAr: 'فرع',
        addressAr: 'عنوان',
        weeklyHours: WEEK_9_TO_5,
      });
    });

    it('is refused while an active employee works there, and allowed after they are deactivated', async () => {
      const employee = await prisma.employee.create({
        data: {
          email: 'e@ramz.test',
          fullName: 'موظف',
          passwordHash: 'x',
          role: 'EMPLOYEE',
          branchId: branch.id,
        },
      });
      await expect(admin.updateBranch(ACTOR, branch.id, { active: false })).rejects.toMatchObject({
        code: 'BRANCH_HAS_ACTIVE_EMPLOYEES',
      });
      await prisma.employee.update({ where: { id: employee.id }, data: { active: false } });
      await expect(admin.updateBranch(ACTOR, branch.id, { active: false })).resolves.toMatchObject({
        active: false,
      });
    });

    it('is refused while a paid ticket waits for an employee in that branch', async () => {
      const { service } = await createTree();
      const paid = new Date();
      await prisma.ticket.create({
        data: {
          publicCode: 'RZ-CAT00002',
          serviceId: service.id,
          serviceNameSnapshot: 'x',
          priceHalalas: 150,
          pricingModelSnapshot: 'PER_UNIT',
          unitPriceHalalas: 150,
          quantity: 1,
          branchId: branch.id,
          customerName: 'عميل',
          customerPhone: '+966500000000',
          customerEmail: 'c@example.test',
          details: {},
          status: 'PAID_UNASSIGNED',
          paidAt: paid,
          dueAt: new Date(paid.getTime() + 24 * 3600 * 1000),
        },
      });
      await expect(admin.updateBranch(ACTOR, branch.id, { active: false })).rejects.toMatchObject({
        code: 'BRANCH_HAS_OPEN_TICKETS',
      });
      expect((await prisma.branch.findUnique({ where: { id: branch.id } })).active).toBe(true);
    });
  });
});
