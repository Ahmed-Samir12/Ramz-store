import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { clearKnowledgeCache, getKnowledge } from '../../src/modules/chat/chat.knowledge.js';
import { resetDb } from '../helpers/db.js';
import { WEEK_9_TO_5 } from '../helpers/hours.js';

// The chat assistant's knowledge read from the real ramz_test database, with every catalog change made through the
// real admin service (so the "changed" signal is the one production uses). ADR-043.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ACTOR = 1;

const serviceData = (groupId, slug, over = {}) => ({
  serviceGroupId: groupId,
  slug,
  nameAr: `خدمة ${slug}`,
  descriptionAr: 'وصف',
  pricingModel: 'FIXED',
  priceHalalas: 2550,
  priceUnitLabel: null,
  requiredDocsAr: ['الهوية'],
  formSchema: { fields: [] },
  sortOrder: 0,
  ...over,
});

async function tree() {
  const category = await admin.createCategory(ACTOR, { slug: 'cat', nameAr: 'فئة', sortOrder: 0 });
  const group = await admin.createGroup(ACTOR, {
    categoryId: category.id,
    slug: 'grp',
    nameAr: 'مجموعة',
    sortOrder: 0,
  });
  const visible = await admin.createService(ACTOR, serviceData(group.id, 'visible'));
  const branch = await admin.createBranch(ACTOR, {
    slug: 'b1',
    nameAr: 'فرع أول',
    addressAr: 'عنوان',
    weeklyHours: WEEK_9_TO_5,
  });
  return { category, group, visible, branch };
}

const slugs = (knowledge) => knowledge.services.map((s) => s.slug);

integrationDescribe('chat knowledge on a real database', () => {
  beforeEach(async () => {
    await resetDb();
    clearKnowledgeCache();
  });

  it('holds active services and branches with prices exactly as stored', async () => {
    const { group } = await tree();
    await admin.createService(
      ACTOR,
      serviceData(group.id, 'per-copy', {
        pricingModel: 'PER_UNIT',
        priceHalalas: 305,
        priceUnitLabel: 'للنسخة',
        formSchema: {
          fields: [
            { name: 'quantity', label: 'العدد', type: 'number', required: true, min: 1, max: 100 },
          ],
        },
      }),
    );

    const knowledge = await getKnowledge();
    const stored = await prisma.service.findMany({ select: { slug: true, priceHalalas: true } });
    expect(slugs(knowledge)).toEqual(['visible', 'per-copy']);
    for (const row of stored) {
      const amount = `${Math.floor(row.priceHalalas / 100)}.${String(row.priceHalalas % 100).padStart(2, '0')}`;
      expect(knowledge.bySlug.get(row.slug).price.ar.startsWith(`${amount} ريال`)).toBe(true);
    }
    expect(knowledge.bySlug.get('per-copy').price.ar).toBe('3.05 ريال للنسخة');
    expect(knowledge.branches).toEqual([
      {
        name: 'فرع أول',
        address: 'عنوان',
        hours: {
          ar: 'السبت – الخميس: 9:00 ص – 5:00 م؛ الجمعة: مغلق',
          en: 'Sat – Thu: 9:00 AM – 5:00 PM; Fri: Closed',
        },
      },
    ]);
  });

  it('never holds an inactive service, group, category or branch', async () => {
    const { group, branch } = await tree();
    const off = await admin.createService(ACTOR, serviceData(group.id, 'off'));
    await admin.updateService(ACTOR, off.id, { active: false });
    await admin.updateBranch(ACTOR, branch.id, { active: false });

    const category2 = await admin.createCategory(ACTOR, { slug: 'c2', nameAr: 'ف2', sortOrder: 1 });
    const hiddenGroup = await admin.createGroup(ACTOR, {
      categoryId: category2.id,
      slug: 'g2',
      nameAr: 'م2',
      sortOrder: 0,
    });
    await admin.createService(ACTOR, serviceData(hiddenGroup.id, 'in-off-group'));
    await admin.updateGroup(ACTOR, hiddenGroup.id, { active: false });

    const category3 = await admin.createCategory(ACTOR, { slug: 'c3', nameAr: 'ف3', sortOrder: 2 });
    const group3 = await admin.createGroup(ACTOR, {
      categoryId: category3.id,
      slug: 'g3',
      nameAr: 'م3',
      sortOrder: 0,
    });
    await admin.createService(ACTOR, serviceData(group3.id, 'in-off-category'));
    await admin.updateCategory(ACTOR, category3.id, { active: false });

    const knowledge = await getKnowledge();
    expect(slugs(knowledge)).toEqual(['visible']);
    expect(knowledge.branches).toEqual([]);
  });

  it('sees an admin change at once, without waiting for the 60-second cache', async () => {
    const { visible } = await tree();
    expect((await getKnowledge()).bySlug.get('visible').price.ar).toBe('25.50 ريال');

    await admin.updateService(ACTOR, visible.id, { priceHalalas: 9900 });
    expect((await getKnowledge()).bySlug.get('visible').price.ar).toBe('99.00 ريال');

    await admin.updateService(ACTOR, visible.id, { active: false });
    expect(slugs(await getKnowledge())).toEqual([]);
  });

  it('a rolled-back admin write does not throw the cached copy away', async () => {
    await tree();
    await getKnowledge();
    const before = await getKnowledge();
    await expect(
      admin.createCategory(ACTOR, { slug: 'cat', nameAr: 'مكرر', sortOrder: 0 }),
    ).rejects.toMatchObject({ code: 'SLUG_TAKEN' });
    expect(await getKnowledge()).toBe(before);
  });
});
