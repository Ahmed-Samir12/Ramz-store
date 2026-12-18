import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/modules/chat/chat.repository.js', () => ({ loadCatalog: vi.fn() }));

const repo = await import('../src/modules/chat/chat.repository.js');
const { bumpCatalogVersion } = await import('../src/shared/catalog-cache.js');
const { buildKnowledge, clearKnowledgeCache, formatPrices, getKnowledge, riyalsText } =
  await import('../src/modules/chat/chat.knowledge.js');
const { seedKnowledge } = await import('./helpers/chat-knowledge.js');
const { WEEK_9_TO_5 } = await import('./helpers/hours.js');

function rows(
  services,
  branches = [{ nameAr: 'فرع', addressAr: 'شارع', weeklyHours: WEEK_9_TO_5 }],
) {
  return {
    categories: [
      { slug: 'c', nameAr: 'فئة', serviceGroups: [{ slug: 'g', nameAr: 'مجموعة', services }] },
    ],
    branches,
  };
}

const service = (over = {}) => ({
  slug: 'business-commercial-registration',
  nameAr: 'إصدار السجل التجاري',
  descriptionAr: 'وصف',
  pricingModel: 'FIXED',
  priceHalalas: 15000,
  priceUnitLabel: null,
  requiredDocsAr: ['صورة الهوية'],
  ...over,
});

describe('chat knowledge: prices', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [2550, '25.50'],
    [15000, '150.00'],
    [99999999, '999999.99'],
  ])('riyalsText(%i) = %s', (halalas, text) => {
    expect(riyalsText(halalas)).toBe(text);
  });

  it.each([
    [
      { pricingModel: 'FIXED', priceHalalas: 5000, priceUnitLabel: null },
      '50.00 ريال',
      'SAR 50.00',
    ],
    [
      { pricingModel: 'PER_UNIT', priceHalalas: 300, priceUnitLabel: 'للنسخة' },
      '3.00 ريال للنسخة',
      'SAR 3.00 per unit',
    ],
    [
      { pricingModel: 'PER_UNIT', priceHalalas: 300, priceUnitLabel: null },
      '3.00 ريال للوحدة',
      'SAR 3.00 per unit',
    ],
    [
      { pricingModel: 'MONTHLY', priceHalalas: 50000, priceUnitLabel: 'شهريًا' },
      '500.00 ريال شهريًا',
      'SAR 500.00 per month',
    ],
  ])('formats %o', (input, ar, en) => {
    expect(formatPrices(input)).toEqual({ ar, en });
  });

  it.each([null, undefined, 0, -100, 1.5])('no price for %s', (priceHalalas) => {
    expect(formatPrices({ pricingModel: 'FIXED', priceHalalas, priceUnitLabel: null })).toBeNull();
  });
});

describe('chat knowledge: buildKnowledge', () => {
  it('keeps the catalog order and prepares every service', () => {
    const knowledge = buildKnowledge(rows([service(), service({ slug: 'b', nameAr: 'ثانية' })]));
    expect(knowledge.services.map((s) => s.slug)).toEqual([
      'business-commercial-registration',
      'b',
    ]);
    const first = knowledge.bySlug.get('business-commercial-registration');
    expect(first).toMatchObject({
      name: 'إصدار السجل التجاري',
      price: { ar: '150.00 ريال', en: 'SAR 150.00' },
      categoryName: 'فئة',
    });
    // Arabic name words without the article, slug words without the category word.
    expect(first.words).toEqual(
      expect.arrayContaining(['اصدار', 'سجل', 'تجاري', 'commercial', 'registration']),
    );
    expect(first.words).not.toContain('business');
    // ADR-066: an old row's document list never reaches the assistant's knowledge.
    expect(first).not.toHaveProperty('documents');
  });

  it('removes control and bidi characters from admin text', () => {
    const knowledge = buildKnowledge(
      rows(
        [
          service({
            nameAr: 'اسم\u202Eمقلوب',
            descriptionAr: 'سطر\nجديد',
            requiredDocsAr: ['\u200F', 'هوية\u0007'],
          }),
        ],
        [
          {
            nameAr: 'فرع\u2066',
            addressAr: 'شارع\r\nx',
            legacyWorkingHours: '8\u202E (Asia/Riyadh)',
          },
        ],
      ),
    );
    const [s] = knowledge.services;
    expect(s.name).toBe('اسممقلوب');
    expect(s.description).toBe('سطر جديد');
    expect(knowledge.branches[0]).toEqual({
      name: 'فرع',
      address: 'شارع x',
      hours: { ar: '8', en: '8' }, // legacy text: cleaned, timezone label removed
    });
  });

  it('builds the seed catalog: 7 services, 3 branches, every price from the data', () => {
    const knowledge = seedKnowledge();
    expect(knowledge.services).toHaveLength(7);
    expect(knowledge.branches).toHaveLength(3);
    expect(knowledge.bySlug.get('student-academic-certificates').price.ar).toBe('3.00 ريال للنسخة');
  });
});

describe('chat knowledge: cache', () => {
  let clock;
  const now = () => clock;

  beforeEach(() => {
    clock = 1_000_000;
    clearKnowledgeCache();
    repo.loadCatalog.mockReset();
    repo.loadCatalog.mockResolvedValue(rows([service()]));
  });
  afterEach(() => clearKnowledgeCache());

  it('reads the database once within 60 seconds, again after', async () => {
    await getKnowledge(now);
    clock += 59_999;
    await getKnowledge(now);
    expect(repo.loadCatalog).toHaveBeenCalledTimes(1);
    clock += 1;
    await getKnowledge(now);
    expect(repo.loadCatalog).toHaveBeenCalledTimes(2);
  });

  it('rebuilds at once after an admin change (catalog version bump)', async () => {
    await getKnowledge(now);
    repo.loadCatalog.mockResolvedValue(rows([service({ priceHalalas: 20000 })]));
    bumpCatalogVersion();
    const knowledge = await getKnowledge(now);
    expect(knowledge.services[0].price.ar).toBe('200.00 ريال');
    expect(repo.loadCatalog).toHaveBeenCalledTimes(2);
  });

  it('shares one database read between concurrent misses', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => getKnowledge(now)));
    expect(repo.loadCatalog).toHaveBeenCalledTimes(1);
    expect(new Set(results).size).toBe(1);
  });

  it('does not cache a copy read while an admin change committed', async () => {
    let release;
    repo.loadCatalog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(rows([service({ priceHalalas: 100 })]));
        }),
    );
    const first = getKnowledge(now);
    await Promise.resolve();
    bumpCatalogVersion(); // the admin commit lands while the read is in flight
    release();
    expect((await first).services[0].price.ar).toBe('1.00 ريال');

    repo.loadCatalog.mockResolvedValue(rows([service({ priceHalalas: 200 })]));
    expect((await getKnowledge(now)).services[0].price.ar).toBe('2.00 ريال');
  });

  it('does not cache a failed read', async () => {
    repo.loadCatalog.mockRejectedValueOnce(new Error('db down'));
    await expect(getKnowledge(now)).rejects.toThrow('db down');
    await expect(getKnowledge(now)).resolves.toBeTruthy();
    expect(repo.loadCatalog).toHaveBeenCalledTimes(2);
  });
});
