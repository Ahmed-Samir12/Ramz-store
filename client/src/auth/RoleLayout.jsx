import { AdminLayout } from '../pages/admin/AdminLayout.jsx';
import { StaffLayout } from '../pages/staff/StaffLayout.jsx';
import { useAuth } from './AuthContext.jsx';

// One /me page for both roles (T7.5): the admin sees it inside the admin sidebar, an employee inside the employee
// sidebar. For an employee that is StaffLayout, so the presence heartbeat keeps running on /me too (ADR-032).
export function RoleLayout() {
  const { staff } = useAuth();
  return staff.role === 'ADMIN' ? <AdminLayout /> : <StaffLayout />;
}
