// HTTP only (M7, ADR-045). Admin routes run behind requireStaff -> requirePasswordChanged -> requireAdmin, employee
// routes behind requireStaff -> requirePasswordChanged -> requireEmployee (see the routes file). The employee is
// ALWAYS req.staff.id: no route accepts an employee id, and the query schemas refuse unknown keys.
import * as service from './statistics.service.js';

// GET /api/v1/admin/statistics/overview?period=30d | ?from=YYYY-MM-DD&to=YYYY-MM-DD
export async function adminOverview(req, res) {
  res.json(await service.adminOverview(req.validated.query));
}

// GET /api/v1/admin/statistics/trends?period=30d&granularity=day|week|month
export async function adminTrends(req, res) {
  res.json(await service.adminTrends(req.validated.query));
}

// GET /api/v1/admin/statistics/breakdowns?period=30d
export async function adminBreakdowns(req, res) {
  res.json(await service.adminBreakdowns(req.validated.query));
}

// GET /api/v1/admin/statistics/employees?period=30d&sort=completed&order=desc
export async function adminEmployees(req, res) {
  res.json(await service.adminEmployees(req.validated.query));
}

// GET /api/v1/staff/statistics/overview?period=30d
export async function staffOverview(req, res) {
  res.json(await service.staffOverview(req.staff.id, req.validated.query));
}

// GET /api/v1/staff/statistics/trends?period=30d
export async function staffTrends(req, res) {
  res.json(await service.staffTrends(req.staff.id, req.validated.query));
}
