// Admin catalog management (T2.2). Business rules live here; the controller only handles HTTP.
// Every change and its audit row are written in ONE transaction: both are saved or neither is.
// There is no hard delete anywhere: tickets point at services and branches, so "remove" means active = false.
import { runInTransaction } from '../../database/prisma.js';
import { recordAudit } from '../../shared/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors.js';
import * as repo from './catalog-admin.repository.js';

// Prisma's "unique constraint failed" code. On these tables the only unique field an admin can type is the slug.
const isUniqueViolation = (err) => err?.code === 'P2002';

const invalid = (path, code) =>
  new ValidationError([{ location: 'body', path, code, message: code }]);

// One implementation of "list, get, create, update" for all four tables.
// `beforeCreate(tx, data)` and `beforeUpdate(tx, current, data)` are the per-table rules.
function crudService({ kind, repository, beforeCreate, beforeUpdate }) {
  const audit = (tx, actorId, action, targetId) =>
    recordAudit(tx, { actorId, action: `${kind}.${action}`, targetType: kind, targetId });

  return {
    list: () => repository.list(),

    async get(id) {
      const row = await repository.find(id);
      if (!row) throw new NotFoundError();
      return row;
    },

    async create(actorId, data) {
      try {
        return await runInTransaction(async (tx) => {
          await beforeCreate?.(tx, data);
          const row = await repository.create(data, tx);
          await audit(tx, actorId, 'create', row.id);
          return row;
        });
      } catch (err) {
        if (isUniqueViolation(err))
          throw new ConflictError('The slug is already used', 'SLUG_TAKEN');
        throw err;
      }
    },

    update(actorId, id, data) {
      return runInTransaction(async (tx) => {
        const current = await repository.find(id, tx);
        if (!current) throw new NotFoundError();
        await beforeUpdate?.(tx, current, data);

        const row = await repository.update(id, data, tx);

        // One audit row per fact: a content change, and/or an on/off switch.
        const { active, ...content } = data;
        if (Object.keys(content).length > 0) await audit(tx, actorId, 'update', id);
        if (active !== undefined && active !== current.active) {
          await audit(tx, actorId, active ? 'activate' : 'deactivate', id);
        }
        return row;
      });
    },
  };
}

async function requireCategory(tx, { categoryId }) {
  if (!(await repo.categories.find(categoryId, tx)))
    throw invalid('categoryId', 'invalid_category');
}

async function requireGroup(tx, { serviceGroupId }) {
  if (serviceGroupId === undefined) return; // an update that does not move the service
  if (!(await repo.groups.find(serviceGroupId, tx)))
    throw invalid('serviceGroupId', 'invalid_group');
}

// A branch cannot be switched off while people or paid tickets depend on it. The lock makes the two counts
// and the update one atomic step with respect to code that adds employees or tickets to the branch.
async function guardBranchDeactivation(tx, current, data) {
  if (data.active !== false || !current.active) return;
  await repo.lockBranch(current.id, tx);
  if ((await repo.countActiveEmployees(current.id, tx)) > 0) {
    throw new ConflictError(
      'The branch has active employees: move or deactivate them first',
      'BRANCH_HAS_ACTIVE_EMPLOYEES',
    );
  }
  if ((await repo.countUnfinishedTickets(current.id, tx)) > 0) {
    throw new ConflictError(
      'The branch has unfinished tickets: finish or reassign them first',
      'BRANCH_HAS_OPEN_TICKETS',
    );
  }
}

export const categories = crudService({ kind: 'category', repository: repo.categories });

export const groups = crudService({
  kind: 'service_group',
  repository: repo.groups,
  beforeCreate: requireCategory,
});

export const services = crudService({
  kind: 'service',
  repository: repo.services,
  beforeCreate: requireGroup,
  beforeUpdate: (tx, _current, data) => requireGroup(tx, data),
});

export const branches = crudService({
  kind: 'branch',
  repository: repo.branches,
  beforeUpdate: guardBranchDeactivation,
});
