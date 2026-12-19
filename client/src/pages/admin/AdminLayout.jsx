import { Suspense } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { Loader } from '../../components/Loader.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import { DashboardShell } from '../../components/dashboard/DashboardShell.jsx';

// The frame of every admin page (M7, ADR-045): the dashboard sidebar with the admin's real pages only (no link to a
// page that does not exist). الموظفون was added with its page (ADR-047). The nav keeps its accessible name
// "قائمة الإدارة" (tests and screen-reader users rely on it).
const ADMIN_NAV = [
  { to: '/admin', end: true, label: 'نظرة عامة', icon: 'grid' },
  { to: '/admin/tickets', label: 'الطلبات', icon: 'ticket' },
  { to: '/admin/services', label: 'الخدمات', icon: 'layers' },
  { to: '/admin/service-requests', label: 'طلبات الخدمات الجديدة', icon: 'plus' },
  { to: '/admin/categories', label: 'التصنيفات والمجموعات', icon: 'tag' },
  { to: '/admin/branches', label: 'الفروع', icon: 'building' },
  { to: '/admin/employees', label: 'الموظفون', icon: 'users' },
  { to: '/admin/availability', label: 'الحضور', icon: 'clock' },
  { to: '/admin/refunds', label: 'الاستردادات', icon: 'refund' },
  { to: '/admin/notifications', label: 'إبلاغ العملاء', icon: 'bell' },
  { to: '/admin/reviews', label: 'آراء العملاء', icon: 'quote' },
  { to: '/me', label: 'حسابي', icon: 'user' },
];

export function AdminLayout() {
  const { staff, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  const identity = (
    <>
      <span className="dash-identity__avatar" aria-hidden="true">
        {staff.fullName.trim().charAt(0)}
      </span>
      <span className="dash-identity__text">
        <strong>{staff.fullName}</strong>
        <span className="muted">مدير النظام</span>
      </span>
    </>
  );

  return (
    <DashboardShell
      navLabel="قائمة الإدارة"
      items={ADMIN_NAV}
      identity={identity}
      onLogout={onLogout}
    >
      <Suspense fallback={<Loader page />}>
        <Outlet />
      </Suspense>
    </DashboardShell>
  );
}
