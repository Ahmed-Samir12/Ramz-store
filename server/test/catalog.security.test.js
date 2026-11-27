import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Public catalog: caching rules, no leaks, rate limit, read-only. The real app; only the database layer is replaced.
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
const { catalogRouter } = await import('../src/modules/catalog/catalog.routes.js');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.repo.listCategoriesWithServices.mockResolvedValue([]);
  mocks.repo.findCategoryBySlug.mockResolvedValue({ slug: 'a', nameAr: 'ا', serviceGroups: [] });
  mocks.repo.findServiceBySlug.mockResolvedValue(null);
});

describe('Cache-Control on the public routes', () => {
  it('is public, max-age=60 on a 200 and nothing public on any other status', async () => {
    const app = createApp();
    const ok = await request(app).get('/api/v1/catalog');
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toBe('public, max-age=60');

    const notFound = await request(app).get('/api/v1/services/nope');
    expect(notFound.status).toBe(404);
    expect(notFound.headers['cache-control']).toContain('no-store');
    expect(notFound.headers['cache-control']).not.toContain('public');

    const badSlug = await request(app).get('/api/v1/services/BAD_SLUG');
    expect(badSlug.status).toBe(400);
    expect(badSlug.headers['cache-control']).toContain('no-store');

    mocks.repo.listCategoriesWithServices.mockRejectedValue(new Error('db down'));
    const broken = await request(app).get('/api/v1/catalog');
    expect(broken.status).toBe(500);
    expect(broken.headers['cache-control']).toContain('no-store');
  });
});

describe('slug parameters are validated before the database is touched', () => {
  it.each(['UPPER', 'a_b', 'a b', 'x'.repeat(61), '%00', '..', "a'--", 'a;b'])(
    'rejects %j',
    async (slug) => {
      const app = createApp();
      for (const base of ['categories', 'services']) {
        const res = await request(app).get(`/api/v1/${base}/${encodeURIComponent(slug)}`);
        expect(res.status).toBe(400);
      }
      expect(mocks.repo.findCategoryBySlug).not.toHaveBeenCalled();
      expect(mocks.repo.findServiceBySlug).not.toHaveBeenCalled();
    },
  );
});

describe('errors', () => {
  it('a database failure is a generic 500 with no internals', async () => {
    mocks.repo.findServiceBySlug.mockRejectedValue(
      new Error('Invalid `prisma.service.findFirst()` invocation: SELECT * FROM services'),
    );
    const res = await request(createApp()).get('/api/v1/services/copy');
    expect(res.status).toBe(500);
    expect(Object.keys(res.body.error).sort()).toEqual(['code', 'message', 'requestId']);
    const text = JSON.stringify(res.body);
    for (const secret of ['prisma', 'SELECT', 'invocation', '.js:', 'node_modules']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('the public router is read-only', () => {
  it('has only GET routes and no login guard; a POST, PATCH or DELETE finds nothing', async () => {
    const methods = catalogRouter.stack
      .filter((layer) => layer.route)
      .flatMap((layer) => Object.keys(layer.route.methods));
    expect(new Set(methods)).toEqual(new Set(['get']));
    expect(catalogRouter.stack.every((layer) => layer.route)).toBe(true);

    const agent = request.agent(createApp());
    const { csrfToken } = (await agent.get('/api/v1/csrf')).body;
    for (const method of ['post', 'patch', 'delete']) {
      const res = await agent[method]('/api/v1/catalog').set('X-CSRF-Token', csrfToken).send({});
      expect(res.status).toBe(404);
    }
  });
});

describe('rate limit', () => {
  it('stops one IP after the global limit (600 per 15 minutes), in the normal error format', async () => {
    const app = createApp();
    const statuses = [];
    for (let batch = 0; batch < 13; batch += 1) {
      const results = await Promise.all(
        Array.from({ length: 50 }, () => request(app).get('/api/v1/catalog')),
      );
      statuses.push(...results.map((res) => res.status));
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(600);
    expect(statuses.filter((s) => s === 429)).toHaveLength(50);

    const blocked = await request(app).get('/api/v1/catalog');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(blocked.headers['cache-control']).toContain('no-store');
  }, 60_000);
});

describe('queries are parameterized', () => {
  // Prisma builds parameterized SQL for every normal query. String-built SQL is only possible through the
  // "Unsafe" raw methods or raw calls that are not tagged templates, so neither may appear in the catalog code.
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/modules');
  const files = ['catalog', 'catalog-admin'].flatMap((dir) =>
    readdirSync(path.join(root, dir)).map((name) => path.join(root, dir, name)),
  );

  it('has no Unsafe raw query, no untagged raw call and no Prisma.raw', () => {
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/\$(?:query|execute)RawUnsafe/);
      expect(source, file).not.toMatch(/\$(?:query|execute)Raw\s*\(/);
      expect(source, file).not.toMatch(/Prisma\.raw\(/);
    }
  });
});
