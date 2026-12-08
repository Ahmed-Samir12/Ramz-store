import { Navigate, Outlet, useLocation } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle.js';
import { useAuth } from './AuthContext.jsx';

// For pages every logged-in staff member may open, whatever the role (/me, T7.5). Same states as RequireAdmin and
// RequireEmployee. Only a convenience: the API refuses anyone without a valid session anyway.
export function RequireSignedIn() {
  const { status, staff, retry } = useAuth();
  const location = useLocation();
  usePageTitle('حسابي');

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
  return <Outlet />;
}
