import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The public catalog (T2.1) through the real app. Only the database layer is replaced.
const mocks = vi.hoisted(() => ({
  repo: {
    listCategoriesWithServices: vi.fn(),
    findCategoryBySlug: vi.fn(),
    findServiceBySlug: vi.fn(),
  },
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: {}, runInTransaction: (work) => work({}) }));
vi.mock('../src/modules/catalog/catalog.repository.js', () => mocks.repo);

const { createApp } = await import('../src/app.js');
const app = createApp();

const copy = {
  slug: 'copy',
  nameAr: 'تصوير',
  pricingModel: 'FIXED',
  priceHalalas: 500,
  priceUnitLabel: null,
};
const category = {
  slug: 'student',
  nameAr: 'الخدمات الطلابية',
  serviceGroups: [
    { slug: 'exams', nameAr: 'الاختبارات', services: [copy] },
    { slug: 'empty', nameAr: 'مجموعة فارغة', services: [] },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.repo.listCategoriesWithServices.mockResolvedValue([category]);
  mocks.repo.findCategoryBySlug.mockImplementation(async (slug) =>
    slug === 'student' ? category : null,
  );
  mocks.repo.findServiceBySlug.mockResolvedValue(null);
});

describe('GET /api/catalog and /api/categories/:slug', () => {
  it('needs no login, hides groups without services, and may be cached for a minute', async () => {
    const res = await request(app).get('/api/v1/catalog');
    expect(res.status).toBe(200);
    expect(res.body.categories[0].serviceGroups.map((g) => g.slug)).toEqual(['exams']);
    expect(res.headers['cache-control']).toBe('public, max-age=60');

    const one = await request(app).get('/api/v1/categories/student');
    expect(one.status).toBe(200);
    expect(one.body.category.serviceGroups).toHaveLength(1);
  });

  it('answers an unknown or inactive slug with the same 404, and never caches it', async () => {
    const res = await request(app).get('/api/v1/categories/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.headers['cache-control']).toContain('no-store');
  });
});

describe('GET /api/services/:slug', () => {
  it('returns the service with its category for the breadcrumb', async () => {
    mocks.repo.findServiceBySlug.mockResolvedValue({
      ...copy,
      descriptionAr: 'وصف',
      requiredDocsAr: ['الهوية'],
      serviceGroup: {
        nameAr: 'الاختبارات',
        category: { slug: 'student', nameAr: 'الخدمات الطلابية' },
      },
    });
    const res = await request(app).get('/api/v1/services/copy');
    expect(res.status).toBe(200);
    expect(res.body.service).toMatchObject({ slug: 'copy', groupNameAr: 'الاختبارات' });
    expect(res.body.service.category.slug).toBe('student');
    expect(res.body.service.serviceGroup).toBeUndefined();
  });

  it('gives an unknown and an inactive service exactly the same answer', async () => {
    const a = await request(app).get('/api/v1/services/unknown-one');
    const b = await request(app).get('/api/v1/services/inactive-one'); // the repository returns null for both
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(a.body.error.code).toBe(b.body.error.code);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('rejects a malformed slug before touching the database', async () => {
    const res = await request(app).get('/api/v1/services/Bad_Slug!');
    expect(res.status).toBe(400);
    expect(mocks.repo.findServiceBySlug).not.toHaveBeenCalled();
  });
});
