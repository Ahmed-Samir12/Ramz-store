import { Outlet } from 'react-router';
import { AuthProvider } from './AuthContext.jsx';

// Wraps only the staff and admin routes, so public visitors never call /staff/me.
export function StaffArea() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}
