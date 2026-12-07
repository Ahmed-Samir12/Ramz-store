import { Outlet, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthContext.jsx';
import { usePresence } from '../../hooks/usePresence.js';

// The frame of every employee page. It owns the heartbeat (ADR-032: "move usePresence into a layout around all staff
// pages"), so the employee stays online while they move between the dashboard and a ticket. The pages read the
// presence through the outlet context.
export function StaffLayout() {
  const { staff, logout, retry } = useAuth();
  const navigate = useNavigate();
  const presence = usePresence({ onUnauthorized: retry });

  async function onLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  return (
    <div className="wrap">
      <div className="actions">
        <h1 className="section-title">أهلاً {staff.fullName}</h1>
        <button type="button" className="btn btn--ghost btn--small" onClick={onLogout}>
          تسجيل الخروج
        </button>
      </div>
      <Outlet context={presence} />
    </div>
  );
}
