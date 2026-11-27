// HTTP only: read the validated request, call the service, send the answer.
// Every route runs behind requireStaff, requirePasswordChanged and requireAdmin (see the routes file).
// The JSON keys are part of the contract with the admin screens ({ category }, { categories }, ...).
import * as admin from './catalog-admin.service.js';

// ---- categories ----------------------------------------------------------------------------------

// GET /api/v1/admin/categories
export async function listCategories(req, res) {
  res.json({ categories: await admin.listCategories() });
}

// GET /api/v1/admin/categories/:id
export async function getCategory(req, res) {
  res.json({ category: await admin.getCategory(req.validated.params.id) });
}

// POST /api/v1/admin/categories
export async function createCategory(req, res) {
  res.status(201).json({ category: await admin.createCategory(req.staff.id, req.validated.body) });
}

// PATCH /api/v1/admin/categories/:id
export async function updateCategory(req, res) {
  const { id } = req.validated.params;
  res.json({ category: await admin.updateCategory(req.staff.id, id, req.validated.body) });
}

// ---- service groups ------------------------------------------------------------------------------

// GET /api/v1/admin/service-groups
export async function listGroups(req, res) {
  res.json({ groups: await admin.listGroups() });
}

// GET /api/v1/admin/service-groups/:id
export async function getGroup(req, res) {
  res.json({ group: await admin.getGroup(req.validated.params.id) });
}

// POST /api/v1/admin/service-groups
export async function createGroup(req, res) {
  res.status(201).json({ group: await admin.createGroup(req.staff.id, req.validated.body) });
}

// PATCH /api/v1/admin/service-groups/:id
export async function updateGroup(req, res) {
  const { id } = req.validated.params;
  res.json({ group: await admin.updateGroup(req.staff.id, id, req.validated.body) });
}

// ---- services ------------------------------------------------------------------------------------

// GET /api/v1/admin/services
export async function listServices(req, res) {
  res.json({ services: await admin.listServices() });
}

// GET /api/v1/admin/services/:id
export async function getService(req, res) {
  res.json({ service: await admin.getService(req.validated.params.id) });
}

// POST /api/v1/admin/services
export async function createService(req, res) {
  res.status(201).json({ service: await admin.createService(req.staff.id, req.validated.body) });
}

// PATCH /api/v1/admin/services/:id
export async function updateService(req, res) {
  const { id } = req.validated.params;
  res.json({ service: await admin.updateService(req.staff.id, id, req.validated.body) });
}

// ---- branches ------------------------------------------------------------------------------------

// GET /api/v1/admin/branches
export async function listBranches(req, res) {
  res.json({ branches: await admin.listBranches() });
}

// GET /api/v1/admin/branches/:id
export async function getBranch(req, res) {
  res.json({ branch: await admin.getBranch(req.validated.params.id) });
}

// POST /api/v1/admin/branches
export async function createBranch(req, res) {
  res.status(201).json({ branch: await admin.createBranch(req.staff.id, req.validated.body) });
}

// PATCH /api/v1/admin/branches/:id
export async function updateBranch(req, res) {
  const { id } = req.validated.params;
  res.json({ branch: await admin.updateBranch(req.staff.id, id, req.validated.body) });
}
