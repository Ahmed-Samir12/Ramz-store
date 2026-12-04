import { useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthContext.jsx';
import { StatusCard } from '../../components/StatusCard.jsx';
import { usePageTitle } from '../../hooks/usePageTitle.js';
import { usePresence } from '../../hooks/usePresence.js';

export function StaffHome() {
  usePageTitle('لوحتي');
  const { staff, logout, retry } = useAuth();
  const navigate = useNavigate();
  const { presence, error, busy, setPref } = usePresence({ onUnauthorized: retry });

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
      <StatusCard presence={presence} busy={busy} error={error} onChange={setPref} />
      <p className="muted">ستظهر طلباتك هنا قريباً.</p>
    </div>
  );
}
