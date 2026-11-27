// HTTP only: read the validated request, call the service, send the answer.
// Every route here runs behind requireStaff, requirePasswordChanged and requireAdmin (see the routes file).
import * as employeesService from './employees.service.js';

// GET /api/v1/admin/employees
export async function list(req, res) {
  res.json({ employees: await employeesService.listEmployees() });
}

// GET /api/v1/admin/employees/:id
export async function get(req, res) {
  res.json({ employee: await employeesService.getEmployee(req.validated.params.id) });
}

// POST /api/v1/admin/employees   body: { fullName, email, branchId, maxOpenTickets? }
// The answer contains the temporary password. It is shown this once and never stored in plain text.
export async function create(req, res) {
  const result = await employeesService.createEmployee(req.staff.id, req.validated.body);
  res.status(201).json(result);
}

// PATCH /api/v1/admin/employees/:id   body: any of { fullName, email, branchId, maxOpenTickets }
export async function update(req, res) {
  const { id } = req.validated.params;
  res.json({
    employee: await employeesService.updateEmployee(req.staff.id, id, req.validated.body),
  });
}

// POST /api/v1/admin/employees/:id/deactivate
export async function deactivate(req, res) {
  const { id } = req.validated.params;
  res.json({ employee: await employeesService.deactivateEmployee(req.staff.id, id) });
}

// POST /api/v1/admin/employees/:id/activate
export async function activate(req, res) {
  const { id } = req.validated.params;
  res.json({ employee: await employeesService.activateEmployee(req.staff.id, id) });
}

// POST /api/v1/admin/employees/:id/reset-password   (answer: { temporaryPassword }, shown once)
export async function resetPassword(req, res) {
  const { id } = req.validated.params;
  res.json(await employeesService.resetEmployeePassword(req.staff.id, id));
}
