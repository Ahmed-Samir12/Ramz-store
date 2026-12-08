// Where to go after login or a password change. `from` comes from the router state, which another page of OUR
// app set, but we still accept only paths inside /admin or exactly /me: never an arbitrary address (open-redirect
// habit).
//
// An /admin `from` is honoured for an ADMIN only. After an admin logs out, RequireAdmin can redirect to the login
// page with from=/admin before the logout navigation runs; on a shared office computer the next person to log in
// may be an employee, who would otherwise land on "this page is for admins only" (seen in the browser, 2026-12-08).
const CONFIRM_LINK = /^\/me\/confirm-email#token=[A-Za-z0-9_-]{43}$/;

export function landing(staff, from) {
  if (staff.mustChangePassword) return '/staff/change-password';
  if (typeof from === 'string' && !from.startsWith('//')) {
    if (from === '/me') return from;
    // ADR-047: the email-confirmation link, opened while logged out, survives the login with its token.
    if (CONFIRM_LINK.test(from)) return from;
    if (from.startsWith('/admin') && staff.role === 'ADMIN') return from;
  }
  return staff.role === 'ADMIN' ? '/admin' : '/staff';
}
