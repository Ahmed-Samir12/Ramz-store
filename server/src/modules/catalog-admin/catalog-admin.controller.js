// HTTP only: read the validated request, call the service, send the answer.
// Every route runs behind requireStaff, requirePasswordChanged and requireAdmin (see the routes file).
import * as admin from './catalog-admin.service.js';

// The four handlers are the same for every table; only the JSON key differs ({ category }, { categories }).
function handlers({ one, many }, service) {
  return {
    list: async (req, res) => {
      res.json({ [many]: await service.list() });
    },
    get: async (req, res) => {
      res.json({ [one]: await service.get(req.validated.params.id) });
    },
    create: async (req, res) => {
      res.status(201).json({ [one]: await service.create(req.staff.id, req.validated.body) });
    },
    update: async (req, res) => {
      const { id } = req.validated.params;
      res.json({ [one]: await service.update(req.staff.id, id, req.validated.body) });
    },
  };
}

export const categories = handlers({ one: 'category', many: 'categories' }, admin.categories);
export const groups = handlers({ one: 'group', many: 'groups' }, admin.groups);
export const services = handlers({ one: 'service', many: 'services' }, admin.services);
export const branches = handlers({ one: 'branch', many: 'branches' }, admin.branches);
