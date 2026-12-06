// Why an admin moves a ticket (T4.8, ADR-037). The codes are the server's (admin-tickets.policy.js); only the wording is here.
export const REASONS = [
  { code: 'EMPLOYEE_UNAVAILABLE', label: 'الموظف غير متاح' },
  { code: 'WORKLOAD_BALANCE', label: 'توزيع الأحمال بين الموظفين' },
  { code: 'EMPLOYEE_REQUEST', label: 'بطلب من الموظف' },
  { code: 'SPECIALIST_NEEDED', label: 'يحتاج موظفاً متخصصاً' },
  { code: 'OTHER', label: 'سبب آخر (اكتبه في الملاحظة)' },
];

export const NOTE_MAX_LENGTH = 200;

// The employees a ticket may go to: the same branch, not the current owner. The server decides again (it also checks
// that the person is active); this only keeps the list short and sensible. `board` is GET /admin/availability.
export function targetsFor(board, ticket) {
  const branch = board?.branches?.find((item) => item.id === ticket.branchId);
  return (branch?.employees ?? []).filter((employee) => employee.id !== ticket.employeeId);
}

// Capacity is a soft limit for an admin: the move is allowed, but the person should know.
export const isFull = (employee) => employee.openTickets >= employee.capacity;
