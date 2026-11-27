import { Navigate, Outlet, useLocation } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useAuth } from './AuthContext.jsx';

// Hides the admin screens from people who are not logged-in admins.
// This is only a convenience: the API refuses them anyway (requireStaff + requireAdmin).
export function RequireAdmin() {
  const { status, staff, retry } = useAuth();
  const location = useLocation();
  usePageTitle('لوحة الإدارة');

  if (status === 'loading') {
    return (
      <p className="state" role="status">
        جارٍ التحميل…
      </p>
    );
  }
  if (status === 'error') {
    return (
      <div className="state state--error" role="alert">
        <p>تعذّر التحقق من الجلسة.</p>
        <button type="button" className="btn" onClick={retry}>
          إعادة المحاولة
        </button>
      </div>
    );
  }
  if (!staff) return <Navigate to="/staff/login" replace state={{ from: location.pathname }} />;
  if (staff.mustChangePassword)
    return <Navigate to="/staff/change-password" replace state={{ from: location.pathname }} />;
  if (staff.role !== 'ADMIN') {
    return (
      <div className="wrap state" role="alert">
        <p>هذه الصفحة للمدير فقط.</p>
      </div>
    );
  }
  return <Outlet />;
}
