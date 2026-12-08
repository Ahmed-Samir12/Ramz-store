import { Suspense } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { Loader } from '../../components/Loader.jsx';
import { useAuth } from '../../auth/AuthContext.jsx';
import { DashboardShell } from '../../components/dashboard/DashboardShell.jsx';
import { useApi } from '../../hooks/useApi.js';
import { usePresence } from '../../hooks/usePresence.js';
import { presenceInfo } from '../../lib/availability.js';

// The frame of every employee page. It owns the heartbeat (ADR-032: "move usePresence into a layout around all staff
// pages"), so the employee stays online while they move between the dashboard, their tickets, a ticket and /me. The
// pages read the presence through the outlet context. M7 (ADR-045) puts the dashboard sidebar around it; the heartbeat
// stays here, outside the sidebar, so a sidebar change can never stop it.
const STAFF_NAV = [
  { to: '/staff', end: true, label: 'لوحة التحكم', icon: 'grid' },
  { to: '/staff/tickets', label: 'طلباتي', icon: 'ticket' },
  { to: '/me', label: 'حسابي', icon: 'user' },
];

export function StaffLayout() {
  const { staff, logout, retry } = useAuth();
  const navigate = useNavigate();
  const presence = usePresence({ onUnauthorized: retry });
  // The branch name for the sidebar. Optional: without it the sidebar simply shows no branch.
  const { data: me } = useApi('/me');

  async function onLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  const status = presence.presence ? presenceInfo(presence.presence.status) : null;
  const identity = (
    <>
      <span className="dash-identity__avatar" aria-hidden="true">
        {staff.fullName.trim().charAt(0)}
      </span>
      <span className="dash-identity__text">
        <strong>{staff.fullName}</strong>
        {me?.account.branch && <span className="muted">{me.account.branch.nameAr}</span>}
        {status && (
          <span className={`presence presence--${status.tone} dash-identity__status`}>
            {`حالتي: ${status.label}`}
          </span>
        )}
      </span>
    </>
  );

  return (
    <DashboardShell
      navLabel="قائمة الموظف"
      items={STAFF_NAV}
      identity={identity}
      onLogout={onLogout}
    >
      <Suspense fallback={<Loader page />}>
        <Outlet context={{ ...presence, branchName: me?.account.branch?.nameAr ?? null }} />
      </Suspense>
    </DashboardShell>
  );
}
