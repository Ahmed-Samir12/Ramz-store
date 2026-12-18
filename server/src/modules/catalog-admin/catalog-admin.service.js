// Admin catalog management (T2.2). Business rules live here; the controller only handles HTTP.
// Every change and its audit row are written in ONE transaction: both are saved or neither is.
// There is no hard delete anywhere: tickets point at services and branches, so "remove" means active = false.
// Four tables, four near-identical groups of functions. The repetition is deliberate: each table can be read
// (and later changed) on its own.
import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { branchHoursLines } from '../../shared/branch-hours.js';
import { bumpCatalogVersion } from '../../shared/catalog-cache.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import * as repo from './catalog-admin.repository.js';
import { quantityIssues, updateServiceIssues } from './catalog-admin.rules.js';

const invalid = (path, code) =>
  new ValidationError([{ location: 'body', path, code, message: code }]);

// ---- small helpers shared by the four tables -----------------------------------------------------

// Prisma's "unique constraint failed" code. On these tables the only unique field an admin can type is the
// slug. We never check first and insert after: the unique index decides, so two requests cannot both win.
function slugTaken(err) {
  if (err?.code === 'P2002') return new ConflictError('The slug is already used', 'SLUG_TAKEN');
  return err;
}

function auditCreate(tx, actorId, kind, row) {
  return recordAudit(tx, { actorId, action: `${kind}.create`, targetType: kind, targetId: row.id });
}

// One audit row per fact: a content change, and/or an on/off switch. `data` is the validated body.
async function auditUpdate(tx, actorId, kind, current, data) {
  const { active, ...content } = data;
  const base = { actorId, targetType: kind, targetId: current.id };
  if (Object.keys(content).length > 0) await recordAudit(tx, { ...base, action: `${kind}.update` });
  if (active !== undefined && active !== current.active) {
    await recordAudit(tx, { ...base, action: `${kind}.${active ? 'activate' : 'deactivate'}` });
  }
}

// Every write goes through here: the transaction, then (only once it has committed) the catalog version bump that
// tells the chat assistant's cache to rebuild (ADR-043). A failed or rolled-back write bumps nothing.
async function writeCatalog(work) {
  const row = await runInTransaction(work);
  bumpCatalogVersion();
  return row;
}

function orNotFound(row) {
  if (!row) throw new NotFoundError();
  return row;
}

// ---- categories ----------------------------------------------------------------------------------

export const listCategories = () => repo.listCategories();

export async function getCategory(id) {
  return orNotFound(await repo.findCategory(id));
}

export async function createCategory(actorId, data) {
  try {
    return await writeCatalog(async (tx) => {
      const row = await repo.createCategory(data, tx);
      await auditCreate(tx, actorId, 'category', row);
      return row;
    });
  } catch (err) {
    throw slugTaken(err);
  }
}

export function updateCategory(actorId, id, data) {
  return writeCatalog(async (tx) => {
    const current = orNotFound(await repo.findCategory(id, tx));
    const row = await repo.updateCategory(id, data, tx);
    await auditUpdate(tx, actorId, 'category', current, data);
    return row;
  });
}

// ---- service groups ------------------------------------------------------------------------------

export const listGroups = () => repo.listGroups();

export async function getGroup(id) {
  return orNotFound(await repo.findGroup(id));
}

export async function createGroup(actorId, data) {
  try {
    return await writeCatalog(async (tx) => {
      if (!(await repo.findCategory(data.categoryId, tx))) {
        throw invalid('categoryId', 'invalid_category');
      }
      const row = await repo.createGroup(data, tx);
      await auditCreate(tx, actorId, 'service_group', row);
      return row;
    });
  } catch (err) {
    throw slugTaken(err);
  }
}

export function updateGroup(actorId, id, data) {
  return writeCatalog(async (tx) => {
    const current = orNotFound(await repo.findGroup(id, tx));
    const row = await repo.updateGroup(id, data, tx);
    await auditUpdate(tx, actorId, 'service_group', current, data);
    return row;
  });
}

// ---- services ------------------------------------------------------------------------------------

export const listServices = () => repo.listServices();

export async function getService(id) {
  return orNotFound(await repo.findService(id));
}

// The rules of "create a service", inside a transaction the CALLER owns: group check, booking-form rules, insert,
// audit row. ADR-066: the service-requests module creates a service and links its request in ONE transaction, so it
// calls this with its own `tx` and bumps the catalog version itself after the commit (catalogWriteCommitted).
// `requireActiveGroup`: the new service must be publicly visible at once (group and category active).
// A taken slug is a P2002 from the unique index; translate it with slugConflict() after the transaction.
export async function createServiceInTransaction(
  tx,
  actorId,
  data,
  { requireActiveGroup = false } = {},
) {
  const group = await repo.findGroup(data.serviceGroupId, tx);
  if (!group || (requireActiveGroup && !(group.active && group.category.active))) {
    throw invalid('serviceGroupId', 'invalid_group');
  }
  const issues = quantityIssues(data);
  if (issues.length > 0) throw new ValidationError(issues);
  const row = await repo.createService(data, tx);
  await auditCreate(tx, actorId, 'service', row);
  return row;
}

// For callers that ran createServiceInTransaction in their own transaction.
export const slugConflict = slugTaken;
export const catalogWriteCommitted = bumpCatalogVersion;

export async function createService(actorId, data) {
  try {
    return await writeCatalog((tx) => createServiceInTransaction(tx, actorId, data));
  } catch (err) {
    throw slugTaken(err);
  }
}

export function updateService(actorId, id, data) {
  return writeCatalog(async (tx) => {
    await repo.lockService(id, tx); // see the repository: the rules below read the stored row
    const current = orNotFound(await repo.findService(id, tx));
    // Only when the request moves the service to another group.
    if (data.serviceGroupId !== undefined && !(await repo.findGroup(data.serviceGroupId, tx))) {
      throw invalid('serviceGroupId', 'invalid_group');
    }
    const issues = updateServiceIssues(current, data);
    if (issues.length > 0) throw new ValidationError(issues);
    const row = await repo.updateService(id, data, tx);
    await auditUpdate(tx, actorId, 'service', current, data);
    return row;
  });
}

// ---- branches ------------------------------------------------------------------------------------

// Every branch the admin API returns also carries `hours`: the same display lines the public site shows (ADR-061).
const withHours = (row) => ({ ...row, hours: branchHoursLines(row) });

export const listBranches = async () => (await repo.listBranches()).map(withHours);

export async function getBranch(id) {
  return withHours(orNotFound(await repo.findBranch(id)));
}

export async function createBranch(actorId, data) {
  try {
    return await writeCatalog(async (tx) => {
      const row = await repo.createBranch(data, tx);
      await auditCreate(tx, actorId, 'branch', row);
      return withHours(row);
    });
  } catch (err) {
    throw slugTaken(err);
  }
}

export function updateBranch(actorId, id, data) {
  return writeCatalog(async (tx) => {
    const current = orNotFound(await repo.findBranch(id, tx));
    if (data.weeklyHours !== undefined) await repo.markHoursWriter(tx);
    if (data.active === false && current.active) await assertBranchIsEmpty(tx, id);
    const row = await repo.updateBranch(id, data, tx);
    await auditUpdate(tx, actorId, 'branch', current, data);
    return withHours(row);
  });
}

// A branch cannot be switched off while people or paid tickets depend on it. The lock makes the two counts
// and the update one atomic step with respect to code that adds employees or tickets to the branch.
async function assertBranchIsEmpty(tx, branchId) {
  await repo.lockBranch(branchId, tx);
  if ((await repo.countActiveEmployees(branchId, tx)) > 0) {
    throw new ConflictError(
      'The branch has active employees: move or deactivate them first',
      'BRANCH_HAS_ACTIVE_EMPLOYEES',
    );
  }
  if ((await repo.countUnfinishedTickets(branchId, tx)) > 0) {
    throw new ConflictError(
      'The branch has unfinished tickets: finish or reassign them first',
      'BRANCH_HAS_OPEN_TICKETS',
    );
  }
}
