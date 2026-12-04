import { Navigate, Outlet, useLocation } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useAuth } from './AuthContext.jsx';

// Hides the employee screens from everybody else. Only a convenience: the API refuses them anyway.
export function RequireEmployee() {
  const { status, staff, retry } = useAuth();
  const location = useLocation();
  usePageTitle('لوحة الموظف');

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
  if (staff.role !== 'EMPLOYEE') {
    return (
      <div className="wrap state" role="alert">
        <p>هذه الصفحة للموظفين فقط.</p>
      </div>
    );
  }
  return <Outlet />;
}
