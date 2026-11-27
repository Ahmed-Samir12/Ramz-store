// HTTP only. These three answers are public and identical for every visitor, so they may be cached
// briefly. The cache header is set ONLY on success: a 404 keeps the default `no-store`.
import * as catalogService from './catalog.service.js';

const PUBLIC_CACHE = 'public, max-age=60';

// GET /api/catalog
export async function catalog(req, res) {
  const body = await catalogService.getCatalog();
  res.set('Cache-Control', PUBLIC_CACHE).json(body);
}

// GET /api/categories/:slug
export async function category(req, res) {
  const body = await catalogService.getCategory(req.validated.params.slug);
  res.set('Cache-Control', PUBLIC_CACHE).json(body);
}

// GET /api/services/:slug
export async function service(req, res) {
  const body = await catalogService.getService(req.validated.params.slug);
  res.set('Cache-Control', PUBLIC_CACHE).json(body);
}
