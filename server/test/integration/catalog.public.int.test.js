import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/database/prisma.js';
import * as admin from '../../src/modules/catalog-admin/catalog-admin.service.js';
import { resetDb } from '../helpers/db.js';

// The PUBLIC API over HTTP against the real ramz_test database (the app, the router, the service and the
// repository are all real). Gated by TEST_DATABASE_URL like the other integration tests.
const integrationDescribe = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const ACTOR = 1;
const app = createApp();

async function createTree() {
  const category = await admin.createCategory(ACTOR, {
    slug: 'student',
    nameAr: 'طلاب',
    sortOrder: 0,
  });
  const group = await admin.createGroup(ACTOR, {
    categoryId: category.id,
    slug: 'exams',
    nameAr: 'اختبارات',
    sortOrder: 0,
  });
  const service = await admin.createService(ACTOR, {
    serviceGroupId: group.id,
    slug: 'copy',
    nameAr: 'تصوير',
    descriptionAr: 'وصف',
    pricingModel: 'FIXED',
    priceHalalas: 500,
    priceUnitLabel: null,
    formSchema: { fields: [{ name: 'copies', label: 'عدد', type: 'checkbox', required: false }] },
    sortOrder: 0,
  });
  // ADR-066: an OLD row may still hold a document list (expand/contract). The public API must never show it.
  await prisma.service.update({ where: { id: service.id }, data: { requiredDocsAr: ['الهوية'] } });
  return { category, group, service };
}

integrationDescribe('public catalog over HTTP on a real database', () => {
  beforeEach(resetDb);

  it('serves the tree with no ids and no form, cached for a minute', async () => {
    await createTree();
    const responses = await Promise.all(
      ['/api/v1/catalog', '/api/v1/categories/student', '/api/v1/services/copy'].map((url) =>
        request(app).get(url),
      ),
    );
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('public, max-age=60');
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(
        /"(?:id|[a-zA-Z]+Id|formSchema|active|createdAt|updatedAt|requiredDocsAr)":/,
      );
    }
    expect(responses[2].body.service).toEqual({
      slug: 'copy',
      nameAr: 'تصوير',
      pricingModel: 'FIXED',
      priceHalalas: 500,
      priceUnitLabel: null,
      descriptionAr: 'وصف',
      groupNameAr: 'اختبارات',
      category: { slug: 'student', nameAr: 'طلاب' },
    });
  });

  it('answers an inactive and an unknown slug with the same 404, and never caches it', async () => {
    const { service } = await createTree();
    await admin.updateService(ACTOR, service.id, { active: false });

    const inactive = await request(app).get('/api/v1/services/copy');
    const unknown = await request(app).get('/api/v1/services/does-not-exist');
    expect(inactive.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(inactive.body.error.code).toBe(unknown.body.error.code);
    expect(inactive.body.error.message).toBe(unknown.body.error.message);
    expect(inactive.headers['cache-control']).toContain('no-store');
  });
});
