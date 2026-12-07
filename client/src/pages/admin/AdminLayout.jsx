import { NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthContext.jsx';

export function AdminLayout() {
  const { staff, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="wrap">
      <nav className="admin-nav" aria-label="قائمة الإدارة">
        <NavLink to="/admin" end>
          نظرة عامة
        </NavLink>
        <NavLink to="/admin/services">الخدمات</NavLink>
        <NavLink to="/admin/categories">التصنيفات والمجموعات</NavLink>
        <NavLink to="/admin/branches">الفروع</NavLink>
        <NavLink to="/admin/tickets">الطلبات</NavLink>
        <NavLink to="/admin/availability">الحضور</NavLink>
        <NavLink to="/admin/refunds">الاستردادات</NavLink>
        <NavLink to="/admin/notifications">إبلاغ العملاء</NavLink>
        <span className="admin-nav__spacer" />
        <span className="muted">{staff.fullName}</span>
        <button type="button" className="btn btn--ghost btn--small" onClick={onLogout}>
          تسجيل الخروج
        </button>
      </nav>
      <Outlet />
    </div>
  );
}
